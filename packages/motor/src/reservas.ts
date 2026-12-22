import { aCupo, COLUMNAS_CUPO, nombreServicio, UNIR_RECURSO, type Contexto, type FilaCupo } from './contexto.ts';
import type { Consulta } from './db.ts';
import { ErrorTurnos } from './errores.ts';
import { ofrecerCupo } from './espera.ts';
import { fechaLegible, sumarMinutos } from './fechas.ts';
import { despachar, encolar } from './mensajeria.ts';
import type { Origen, Reserva } from './tipos.ts';

const HORA = 3_600_000;
export const CUENTA_INACTIVA = 'Esta cuenta está dada de baja. Comunicate con recepción para reactivarla.';

/**
 * Reserva dentro de una transacción ya abierta.
 * Orden de bloqueo: primero la persona, después el cupo. Respetarlo siempre evita
 * que dos operaciones se esperen mutuamente (deadlock). "no key update" excluye a
 * otras reservas, pero deja insertar avisos que apuntan a la misma fila.
 */
export async function reservarEnTransaccion(
  ctx: Contexto, q: Consulta, personaId: number, cupoId: number, origen: Origen,
): Promise<number> {
  const { config } = ctx;
  const t = ctx.ahora();

  const [persona] = await q('select activa from turnos.personas where id = $1 and negocio_id = $2 for no key update', [personaId, config.id]);
  if (!persona) throw new ErrorTurnos('persona_inexistente', 'No encontramos tu cuenta.', 404);
  if (!persona.activa) throw new ErrorTurnos('cuenta_inactiva', CUENTA_INACTIVA, 403);

  // "for share" del recurso: una baja simultánea espera a esta reserva, o esta reserva ve la baja.
  const [cupo] = await q<FilaCupo & { ofrecido_hasta: Date | null; activo: boolean }>(
    `select ${COLUMNAS_CUPO}, c.ofrecido_hasta, rec.activo from turnos.cupos c ${UNIR_RECURSO}
     where c.id = $1 and c.negocio_id = $2 for no key update of c for share of rec`, [cupoId, config.id],
  );
  if (!cupo) throw new ErrorTurnos('cupo_inexistente', 'Ese horario no existe.', 404);
  if (!cupo.activo) throw new ErrorTurnos('recurso_inactivo', 'Ese horario ya no está disponible. Elegí otro.', 410);
  if (new Date(cupo.inicio) <= sumarMinutos(t, config.reglas.anticipacionMinimaMin)) {
    throw new ErrorTurnos('cupo_vencido', 'Ese horario ya no se puede reservar. Elegí uno más adelante.', 410);
  }
  if (origen !== 'lista_espera' && cupo.ofrecido_hasta && new Date(cupo.ofrecido_hasta) > t) {
    throw new ErrorTurnos('cupo_ofrecido', 'Ese horario se le está ofreciendo a la lista de espera. Probá con otro.');
  }
  const [ocupado] = await q(`select 1 from turnos.reservas where cupo_id = $1 and estado <> 'cancelada'`, [cupoId]);
  if (ocupado) throw new ErrorTurnos('cupo_ocupado', 'Alguien reservó ese horario recién. Elegí otro.');

  const activas = await q<{ inicio: Date; fin: Date }>(
    `select c.inicio, c.fin from turnos.reservas r join turnos.cupos c on c.id = r.cupo_id
     where r.persona_id = $1 and r.estado <> 'cancelada' and c.fin > $2`,
    [personaId, t],
  );
  if (activas.length >= config.reglas.maxReservasActivas) {
    throw new ErrorTurnos('demasiadas_reservas', `Podés tener hasta ${config.reglas.maxReservasActivas} turnos a la vez. Cancelá uno para sacar otro.`);
  }
  if (activas.some((a) => new Date(a.inicio) < new Date(cupo.fin) && new Date(a.fin) > new Date(cupo.inicio))) {
    throw new ErrorTurnos('superpuesta', 'Ya tenés otro turno en ese horario.');
  }

  const [reserva] = await q<{ id: number }>(
    'insert into turnos.reservas (negocio_id, cupo_id, persona_id, origen) values ($1, $2, $3, $4) returning id',
    [config.id, cupoId, personaId, origen],
  );
  const c = aCupo(config, cupo);
  await encolar(q, config.id, personaId, `Turno confirmado: ${c.servicio} con ${c.recurso}, ${fechaLegible(c.inicio, config.zonaHoraria)}. ${c.lugar}.`);
  return reserva!.id;
}

export async function reservar(ctx: Contexto, personaId: number, cupoId: number, origen: Origen = 'web'): Promise<Reserva> {
  const id = await ctx.db.transaccion((q) => reservarEnTransaccion(ctx, q, personaId, cupoId, origen));
  await despachar(ctx);
  return (await misReservas(ctx, personaId)).find((r) => r.reservaId === id)!;
}

/** Cancela y, si hay gente esperando, le ofrece el lugar. "equipo" no tiene límite de horas. */
export async function cancelar(ctx: Contexto, reservaId: number, quien: { personaId: number } | 'equipo'): Promise<{ avisados: number }> {
  const { config } = ctx;
  const avisados = await ctx.db.transaccion(async (q) => {
    const [previa] = await q('select cupo_id, persona_id from turnos.reservas where id = $1 and negocio_id = $2', [reservaId, config.id]);
    // El mismo error si no existe o si es ajena: no revela turnos de otras personas.
    if (!previa || (quien !== 'equipo' && previa.persona_id !== quien.personaId)) {
      throw new ErrorTurnos('reserva_inexistente', 'No encontramos ese turno.', 404);
    }
    const [cupo] = await q<FilaCupo>(`select ${COLUMNAS_CUPO} from turnos.cupos c ${UNIR_RECURSO} where c.id = $1 for no key update of c`, [previa.cupo_id]);
    const horasRestantes = (new Date(cupo!.inicio).getTime() - ctx.ahora().getTime()) / HORA;
    if (horasRestantes <= 0) throw new ErrorTurnos('reserva_pasada', 'Ese turno ya pasó.', 410);
    if (quien !== 'equipo' && horasRestantes < config.reglas.horasMinimasCancelacion) {
      throw new ErrorTurnos('cancelacion_tardia', `Faltan menos de ${config.reglas.horasMinimasCancelacion} horas: para cancelar comunicate con ${config.nombre}.`);
    }
    const canceladas = await q(
      `update turnos.reservas set estado = 'cancelada', cancelada = $2 where id = $1 and estado <> 'cancelada' returning id`,
      [reservaId, ctx.ahora()],
    );
    if (canceladas.length === 0) throw new ErrorTurnos('ya_cancelada', 'Ese turno ya estaba cancelado.');

    const cuando = fechaLegible(cupo!.inicio, config.zonaHoraria);
    const servicio = nombreServicio(config, cupo!.servicio_id);
    await encolar(q, config.id, previa.persona_id, quien === 'equipo'
      ? `${config.nombre} tuvo que cancelar tu turno de ${servicio} del ${cuando}. Podés elegir otro horario desde la app.`
      : `Cancelaste tu turno de ${servicio} del ${cuando}.`);
    return ofrecerCupo(ctx, q, cupo!, previa.persona_id);
  });
  await despachar(ctx);
  return { avisados };
}

export async function misReservas({ config, db, ahora }: Contexto, personaId: number): Promise<Reserva[]> {
  const t = ahora();
  const filas = await db.consultar<FilaCupo & { reserva_id: number; origen: Origen; estado: Reserva['estado'] }>(
    `select r.id as reserva_id, r.origen, r.estado, ${COLUMNAS_CUPO}
     from turnos.reservas r join turnos.cupos c on c.id = r.cupo_id ${UNIR_RECURSO}
     where r.negocio_id = $1 and r.persona_id = $2 and r.estado <> 'cancelada' and c.fin > $3
     order by c.inicio`,
    [config.id, personaId, t],
  );
  return filas.map((f) => ({
    ...aCupo(config, f),
    reservaId: f.reserva_id,
    estado: f.estado,
    origen: f.origen,
    cancelable: new Date(f.inicio).getTime() - t.getTime() >= config.reglas.horasMinimasCancelacion * HORA,
  }));
}
