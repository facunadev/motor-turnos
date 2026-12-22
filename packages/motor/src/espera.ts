import { aCupo, COLUMNAS_CUPO, nombreServicio, UNIR_RECURSO, type Contexto, type FilaCupo } from './contexto.ts';
import type { Consulta } from './db.ts';
import { ErrorTurnos } from './errores.ts';
import { fechaLegible, sumarMinutos } from './fechas.ts';
import { firmar, verificar } from './firma.ts';
import { despachar, encolar } from './mensajeria.ts';
import { reservarEnTransaccion } from './reservas.ts';
import type { Cupo, Espera, Franja } from './tipos.ts';

export async function anotarse(ctx: Contexto, personaId: number, servicioId: string, franja: Franja): Promise<void> {
  if (!ctx.config.servicios.some((s) => s.id === servicioId)) {
    throw new ErrorTurnos('servicio_inexistente', 'No encontramos ese servicio.', 404);
  }
  await ctx.db.consultar(
    `insert into turnos.espera (negocio_id, persona_id, servicio_id, franja) values ($1, $2, $3, $4)
     on conflict (persona_id, servicio_id) where estado = 'activa' do update set franja = excluded.franja`,
    [ctx.config.id, personaId, servicioId, franja],
  );
}

export async function salir(ctx: Contexto, personaId: number, esperaId: number): Promise<void> {
  await ctx.db.consultar(
    `update turnos.espera set estado = 'cancelada' where id = $1 and persona_id = $2 and negocio_id = $3 and estado = 'activa'`,
    [esperaId, personaId, ctx.config.id],
  );
}

export async function misEsperas({ config, db }: Contexto, personaId: number): Promise<Espera[]> {
  const filas = await db.consultar(
    `select id, servicio_id, franja, creada from turnos.espera
     where negocio_id = $1 and persona_id = $2 and estado = 'activa' order by id`,
    [config.id, personaId],
  );
  return filas.map((f) => ({
    id: f.id, servicioId: f.servicio_id, servicio: nombreServicio(config, f.servicio_id),
    franja: f.franja, creada: new Date(f.creada).toISOString(),
  }));
}

/**
 * Aparta el cupo recién liberado y avisa a los primeros de la lista.
 * El primero que confirma se lo queda. Si nadie confirma, vuelve solo a la agenda.
 */
export async function ofrecerCupo(ctx: Contexto, q: Consulta, cupo: FilaCupo, exceptoPersonaId: number): Promise<number> {
  const { config } = ctx;
  const t = ctx.ahora();
  const limite = sumarMinutos(new Date(cupo.inicio), -config.reglas.anticipacionMinimaMin);
  const vence = new Date(Math.min(sumarMinutos(t, config.reglas.oferta.minutosVigencia).getTime(), limite.getTime()));
  if (vence <= t) return 0;
  const [atiende] = await q(`select 1 from turnos.cupos c ${UNIR_RECURSO} where c.id = $1 and rec.activo`, [cupo.id]);
  if (!atiende) return 0;

  const interesados = await q<{ id: number; persona_id: number }>(
    `select e.id, e.persona_id from turnos.espera e join turnos.personas p on p.id = e.persona_id and p.activa
     where e.negocio_id = $1 and e.servicio_id = $2 and e.estado = 'activa' and e.persona_id <> $3
       and (e.franja = 'cualquiera' or (e.franja = 'manana') = (extract(hour from $4::timestamptz at time zone $5) < 13))
     order by e.creada, e.id limit $6`,
    [config.id, cupo.servicio_id, exceptoPersonaId, cupo.inicio, config.zonaHoraria, config.reglas.oferta.maxAvisos],
  );
  if (interesados.length === 0) return 0;

  await q('update turnos.cupos set ofrecido_hasta = $2 where id = $1', [cupo.id, vence]);
  const c = aCupo(config, cupo);
  for (const i of interesados) {
    const [oferta] = await q<{ id: number }>(
      'insert into turnos.ofertas (negocio_id, cupo_id, espera_id, persona_id, vence) values ($1, $2, $3, $4, $5) returning id',
      [config.id, cupo.id, i.id, i.persona_id, vence],
    );
    const token = firmar('oferta', { oferta: oferta!.id }, vence, ctx.secreto);
    const hora = fechaLegible(vence, config.zonaHoraria).split(', ')[1];
    await encolar(q, config.id, i.persona_id,
      `Se liberó un turno de ${c.servicio} con ${c.recurso}: ${fechaLegible(c.inicio, config.zonaHoraria)}. Es para quien confirme primero, hasta las ${hora}.`,
      `${ctx.urlBase}/oferta/${token}`);
  }
  return interesados.length;
}

export interface VistaOferta {
  cupo: Cupo;
  vence: string;
  estado: 'disponible' | 'aceptada' | 'perdida' | 'vencida';
}

async function leerOferta(ctx: Contexto, q: Consulta, token: string) {
  const v = verificar<{ oferta: number }>('oferta', token, ctx.secreto, ctx.ahora());
  if (!v) throw new ErrorTurnos('enlace_invalido', 'El enlace no es válido.', 404);
  const [o] = await q('select * from turnos.ofertas where id = $1 and negocio_id = $2', [v.datos.oferta, ctx.config.id]);
  if (!o) throw new ErrorTurnos('enlace_invalido', 'El enlace no es válido.', 404);
  const estado: VistaOferta['estado'] = o.estado === 'pendiente' ? (v.vencido ? 'vencida' : 'disponible') : o.estado;
  return { oferta: o, estado };
}

/** Solo mira. Las vistas previas de los mensajeros abren enlaces solas y no deben tomar el turno. */
export async function verOferta(ctx: Contexto, token: string): Promise<VistaOferta> {
  const { oferta, estado } = await leerOferta(ctx, ctx.db.consultar, token);
  const [cupo] = await ctx.db.consultar<FilaCupo>(`select ${COLUMNAS_CUPO} from turnos.cupos c ${UNIR_RECURSO} where c.id = $1`, [oferta.cupo_id]);
  return { cupo: aCupo(ctx.config, cupo!), vence: new Date(oferta.vence).toISOString(), estado };
}

export async function aceptarOferta(ctx: Contexto, token: string): Promise<Cupo> {
  const cupoId = await ctx.db.transaccion(async (q) => {
    const previa = await leerOferta(ctx, q, token);
    // Bloquear el cupo ordena a los que confirman a la vez: pasan de a uno.
    // Primero la persona, igual que en reservarEnTransaccion.
    await q('select 1 from turnos.personas where id = $1 for no key update', [previa.oferta.persona_id]);
    await q('select 1 from turnos.cupos where id = $1 for no key update', [previa.oferta.cupo_id]);
    const { oferta, estado } = await leerOferta(ctx, q, token);
    if (estado === 'aceptada') return oferta.cupo_id as number;
    if (estado === 'perdida') throw new ErrorTurnos('oferta_perdida', 'Otra persona confirmó primero. Seguís en la lista de espera.');
    if (estado === 'vencida') throw new ErrorTurnos('oferta_vencida', 'El plazo para confirmar terminó. Seguís en la lista de espera.', 410);

    await reservarEnTransaccion(ctx, q, oferta.persona_id, oferta.cupo_id, 'lista_espera');
    await q('update turnos.cupos set ofrecido_hasta = null where id = $1', [oferta.cupo_id]);
    await q(`update turnos.ofertas set estado = case when id = $1 then 'aceptada' else 'perdida' end
             where cupo_id = $2 and estado = 'pendiente'`, [oferta.id, oferta.cupo_id]);
    await q(`update turnos.espera set estado = 'atendida' where id = $1`, [oferta.espera_id]);
    return oferta.cupo_id as number;
  });
  await despachar(ctx);
  const [cupo] = await ctx.db.consultar<FilaCupo>(`select ${COLUMNAS_CUPO} from turnos.cupos c ${UNIR_RECURSO} where c.id = $1`, [cupoId]);
  return aCupo(ctx.config, cupo!);
}
