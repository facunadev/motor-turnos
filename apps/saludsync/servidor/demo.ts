import { anotarse, crearPersona, type Contexto } from '@turnos/motor';

/** Cuentas inventadas. Se muestran en la pantalla de ingreso para que cualquiera pueda probar la app. */
export const CUENTAS_DEMO = [
  { documento: '10000001', nombre: 'Marta Benítez', pin: '1111', rol: 'cliente', detalle: 'Paciente' },
  { documento: '10000002', nombre: 'Julián Sosa', pin: '2222', rol: 'cliente', detalle: 'Paciente, espera un turno de Cardiología' },
  { documento: '10000003', nombre: 'Carla Medina', pin: '3333', rol: 'cliente', detalle: 'Paciente, espera un turno de Cardiología' },
  { documento: '90000001', nombre: 'Recepción', pin: '9999', rol: 'equipo', detalle: 'Equipo de la institución' },
] as const;

export async function sembrarDemo(ctx: Contexto): Promise<void> {
  await ctx.db.transaccion(async (q) => {
    await q('select pg_advisory_xact_lock(720415)');
    const [hay] = await q('select 1 from turnos.personas where negocio_id = $1 limit 1', [ctx.config.id]);
    if (hay) return;
    const dentro: Contexto = { ...ctx, db: { ...ctx.db, consultar: q } };
    for (const c of CUENTAS_DEMO) {
      const p = await crearPersona(dentro, c);
      if (c.detalle.includes('espera')) await anotarse(dentro, p.id, 'cardiologia', 'cualquiera');
    }
  });
}
