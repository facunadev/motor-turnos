import { anotarse, crearPersona, type Contexto } from '@turnos/motor';

/** Cuentas inventadas. Se muestran en la pantalla de ingreso para que cualquiera pueda probar la app. */
export const CUENTAS_DEMO = [
  { documento: '10000001', nombre: 'Marta Benítez', pin: '1111', rol: 'cliente', detalle: 'Paciente' },
  { documento: '10000002', nombre: 'Julián Sosa', pin: '2222', rol: 'cliente', detalle: 'Paciente, espera un turno de Cardiología' },
  { documento: '10000003', nombre: 'Carla Medina', pin: '3333', rol: 'cliente', detalle: 'Paciente, espera un turno de Cardiología' },
  { documento: '90000001', nombre: 'Recepción', pin: '9999', rol: 'equipo', detalle: 'Atiende turnos, órdenes y lista de espera' },
  { documento: '90000002', nombre: 'Administración', pin: '8888', rol: 'admin', detalle: 'Además administra usuarios y profesionales' },
] as const;

export async function sembrarDemo(ctx: Contexto): Promise<void> {
  await ctx.db.transaccion(async (q) => {
    await q('select pg_advisory_xact_lock(720415)');
    const filas = await q<{ documento: string }>('select documento from turnos.personas where negocio_id = $1', [ctx.config.id]);
    const cargadas = new Set(filas.map((f) => f.documento));
    const dentro: Contexto = { ...ctx, db: { ...ctx.db, consultar: q } };
    for (const c of CUENTAS_DEMO.filter((x) => !cargadas.has(x.documento))) {
      const p = await crearPersona(dentro, c);
      if (c.rol === 'cliente' && c.detalle.includes('espera')) await anotarse(dentro, p.id, 'cardiologia', 'cualquiera');
    }
  });
}
