import { randomUUID } from 'node:crypto';
import { generarAgenda } from './agenda.ts';
import type { Contexto } from './contexto.ts';
import type { Consulta } from './db.ts';
import { ErrorTurnos } from './errores.ts';
import { fechaLegible } from './fechas.ts';
import { hashearPin } from './firma.ts';
import { despachar, encolar } from './mensajeria.ts';
import type { Recurso, RecursoAdmin, Rol, Usuario } from './tipos.ts';

const plural = (n: number) => (n === 1 ? 'un turno próximo' : `${n} turnos próximos`);

/** Reservas de turnos que todavía no terminaron. Espera $1 = negocio y $2 = ahora. */
const PROXIMAS = `from turnos.reservas r join turnos.cupos c on c.id = r.cupo_id where r.negocio_id = $1 and c.fin > $2`;

export async function listarUsuarios({ config, db, ahora }: Contexto): Promise<Usuario[]> {
  return db.consultar<Usuario>(
    `select p.id, p.documento, p.nombre, p.rol, p.activa,
            (select count(*)::int ${PROXIMAS} and r.persona_id = p.id and r.estado <> 'cancelada') as turnos
     from turnos.personas p where p.negocio_id = $1 order by p.activa desc, p.nombre, p.id limit 500`,
    [config.id, ahora()],
  );
}

export async function editarUsuario({ config, db, ahora }: Contexto, id: number, datos: { nombre: string; rol: Rol; pin?: string }): Promise<void> {
  const pinHash = datos.pin ? await hashearPin(datos.pin) : null;
  await db.transaccion(async (q) => {
    const [p] = await q<{ rol: Rol }>('select rol from turnos.personas where id = $1 and negocio_id = $2 for no key update', [id, config.id]);
    if (!p) throw new ErrorTurnos('usuario_inexistente', 'No encontramos ese usuario.', 404);
    if (p.rol !== datos.rol) {
      const [t] = await q<{ n: number }>(`select count(*)::int as n ${PROXIMAS} and r.persona_id = $3 and r.estado <> 'cancelada'`, [config.id, ahora(), id]);
      if (t!.n > 0) throw new ErrorTurnos('tiene_turnos', `Tiene ${plural(t!.n)}. Cancelalos antes de cambiar el rol.`);
    }
    await q('update turnos.personas set nombre = $2, rol = $3, pin_hash = coalesce($4, pin_hash) where id = $1', [id, datos.nombre, datos.rol, pinHash]);
  });
}

/**
 * Da de baja a una persona. Si tiene turnos próximos, sin "confirmar" avisa y no cambia
 * nada; con "confirmar" los suspende. Suspender conserva el lugar: no se ofrece a otros.
 */
export async function desactivarUsuario(ctx: Contexto, id: number, confirmar: boolean): Promise<{ suspendidos: number }> {
  const { config, db, ahora } = ctx;
  const suspendidos = await db.transaccion(async (q) => {
    // El mismo bloqueo que usa reservar: no puede entrar un turno nuevo en el medio.
    const [p] = await q<{ nombre: string; activa: boolean }>('select nombre, activa from turnos.personas where id = $1 and negocio_id = $2 for no key update', [id, config.id]);
    if (!p) throw new ErrorTurnos('usuario_inexistente', 'No encontramos ese usuario.', 404);
    if (!p.activa) return 0;
    const turnos = await q<TurnoProximo>(
      `select r.id, c.inicio, (select nombre from turnos.recursos where negocio_id = $1 and id = c.recurso_id) as con
       ${PROXIMAS} and r.persona_id = $3 and r.estado = 'confirmada' order by c.inicio`,
      [config.id, ahora(), id],
    );
    if (turnos.length > 0 && !confirmar) throw avisoDeTurnos(config.zonaHoraria, p.nombre, turnos);
    await q('update turnos.personas set activa = false where id = $1', [id]);
    const cambiadas = await suspender(q, turnos.map((t) => t.id));
    if (cambiadas.length > 0) await encolar(q, config.id, id, `Tu cuenta está dada de baja. Tus turnos quedan suspendidos (${cambiadas.length}) hasta que se reactive.`);
    return cambiadas.length;
  });
  await despachar(ctx);
  return { suspendidos };
}

export async function reactivarUsuario(ctx: Contexto, id: number): Promise<{ recuperados: number }> {
  const { config, db } = ctx;
  const recuperados = await db.transaccion(async (q) => {
    const [p] = await q('update turnos.personas set activa = true where id = $1 and negocio_id = $2 returning id', [id, config.id]);
    if (!p) throw new ErrorTurnos('usuario_inexistente', 'No encontramos ese usuario.', 404);
    const filas = await recuperar(ctx, q, 'r.persona_id = $3', id);
    if (filas.length > 0) await encolar(q, config.id, id, `Tu cuenta está activa otra vez. Turnos recuperados: ${filas.length}.`);
    return filas.length;
  });
  await despachar(ctx);
  return { recuperados };
}

export async function listarRecursos({ config, db, ahora }: Contexto): Promise<RecursoAdmin[]> {
  return db.consultar<RecursoAdmin>(
    `select rec.id, rec.nombre, rec.servicio_id as "servicioId", rec.lugar, rec.agenda, rec.activo,
            (select count(*)::int ${PROXIMAS} and c.recurso_id = rec.id and r.estado <> 'cancelada') as turnos
     from turnos.recursos rec where rec.negocio_id = $1 order by rec.activo desc, rec.nombre, rec.id`,
    [config.id, ahora()],
  );
}

const minutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));

export async function crearRecurso(ctx: Contexto, datos: Omit<Recurso, 'id'>): Promise<string> {
  const servicio = ctx.config.servicios.find((s) => s.id === datos.servicioId);
  if (!servicio) throw new ErrorTurnos('servicio_inexistente', 'No encontramos ese servicio.', 404);
  if (datos.agenda.some((b) => minutos(b.hasta) - minutos(b.desde) < servicio.duracionMin)) {
    throw new ErrorTurnos('horario_invalido', `El horario tiene que alcanzar para un turno de ${servicio.duracionMin} minutos.`, 400);
  }
  const id = randomUUID();
  await ctx.db.consultar(
    'insert into turnos.recursos (negocio_id, id, nombre, servicio_id, lugar, agenda) values ($1, $2, $3, $4, $5, $6::jsonb)',
    [ctx.config.id, id, datos.nombre, datos.servicioId, datos.lugar, JSON.stringify(datos.agenda)],
  );
  await generarAgenda(ctx);
  return id;
}

export async function editarRecurso({ config, db }: Contexto, id: string, datos: { nombre: string; lugar: string }): Promise<void> {
  const [r] = await db.consultar(
    'update turnos.recursos set nombre = $3, lugar = $4 where negocio_id = $1 and id = $2 returning id', [config.id, id, datos.nombre, datos.lugar],
  );
  if (!r) throw new ErrorTurnos('recurso_inexistente', 'No encontramos ese registro.', 404);
}

/** Igual que la baja de una persona; además, sus horarios libres dejan de ofrecerse. */
export async function desactivarRecurso(ctx: Contexto, id: string, confirmar: boolean): Promise<{ suspendidos: number }> {
  const { config, db, ahora } = ctx;
  const suspendidos = await db.transaccion(async (q) => {
    const [rec] = await q<{ nombre: string; activo: boolean }>('select nombre, activo from turnos.recursos where negocio_id = $1 and id = $2 for no key update', [config.id, id]);
    if (!rec) throw new ErrorTurnos('recurso_inexistente', 'No encontramos ese registro.', 404);
    if (!rec.activo) return 0;
    const turnos = await q<TurnoProximo>(
      `select r.id, c.inicio, (select nombre from turnos.personas where id = r.persona_id) as con
       ${PROXIMAS} and c.recurso_id = $3 and r.estado = 'confirmada' order by c.inicio`,
      [config.id, ahora(), id],
    );
    if (turnos.length > 0 && !confirmar) throw avisoDeTurnos(config.zonaHoraria, rec.nombre, turnos);
    await q('update turnos.recursos set activo = false where negocio_id = $1 and id = $2', [config.id, id]);
    const cambiadas = await suspender(q, turnos.map((t) => t.id));
    for (const [persona, n] of porPersona(cambiadas)) {
      await encolar(q, config.id, persona, `${rec.nombre} no atiende por ahora. Suspendimos ${n === 1 ? 'tu turno' : `tus ${n} turnos`}: te avisamos si vuelve. También podés cancelar y elegir otro horario.`);
    }
    return cambiadas.length;
  });
  await despachar(ctx);
  return { suspendidos };
}

export async function reactivarRecurso(ctx: Contexto, id: string): Promise<{ recuperados: number }> {
  const { config, db } = ctx;
  const recuperados = await db.transaccion(async (q) => {
    const [rec] = await q<{ nombre: string }>('update turnos.recursos set activo = true where negocio_id = $1 and id = $2 returning nombre', [config.id, id]);
    if (!rec) throw new ErrorTurnos('recurso_inexistente', 'No encontramos ese registro.', 404);
    const filas = await recuperar(ctx, q, 'c.recurso_id = $3', id);
    for (const [persona, n] of porPersona(filas)) {
      await encolar(q, config.id, persona, `${rec.nombre} vuelve a atender. ${n === 1 ? 'Tu turno está confirmado' : `Tus ${n} turnos están confirmados`} otra vez.`);
    }
    return filas.length;
  });
  await generarAgenda(ctx);
  await despachar(ctx);
  return { recuperados };
}

interface TurnoProximo { id: number; inicio: Date; con: string }

function avisoDeTurnos(zona: string, nombre: string, turnos: TurnoProximo[]): ErrorTurnos {
  const n = turnos.length;
  const lista = turnos.slice(0, 5).map((t) => `${fechaLegible(t.inicio, zona)} (${t.con})`).join('; ');
  return new ErrorTurnos('tiene_turnos', `${nombre} tiene ${plural(n)}: ${lista}${n > 5 ? ` y ${n - 5} más` : ''}. Si seguís, ${n === 1 ? 'queda suspendido' : 'quedan suspendidos'} hasta la reactivación.`);
}

function suspender(q: Consulta, ids: number[]): Promise<{ persona_id: number }[]> {
  return q(`update turnos.reservas set estado = 'suspendida' where id = any($1::int[]) and estado = 'confirmada' returning persona_id`, [ids]);
}

/** Vuelve a confirmar lo suspendido que sigue en el futuro, si las dos partes están activas. */
function recuperar({ config, ahora }: Contexto, q: Consulta, filtro: string, valor: number | string): Promise<{ persona_id: number }[]> {
  return q(
    `update turnos.reservas r set estado = 'confirmada'
     from turnos.cupos c, turnos.recursos rec, turnos.personas p
     where c.id = r.cupo_id and rec.negocio_id = c.negocio_id and rec.id = c.recurso_id and p.id = r.persona_id
       and r.negocio_id = $1 and c.inicio > $2 and r.estado = 'suspendida' and rec.activo and p.activa and ${filtro}
     returning r.persona_id`,
    [config.id, ahora(), valor],
  );
}

function porPersona(filas: { persona_id: number }[]): Map<number, number> {
  const cuenta = new Map<number, number>();
  for (const f of filas) cuenta.set(f.persona_id, (cuenta.get(f.persona_id) ?? 0) + 1);
  return cuenta;
}
