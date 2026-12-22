import { canalSimulado, crearProveedor, ESQUEMA, fechaLocal, generarAgenda, type Contexto, type Db, type ProveedorIA } from '@turnos/motor';
import { saludsync } from '../negocio.ts';
import { sembrarDemo } from './demo.ts';

export function crearContexto(db: Db, secreto: string, urlBase: string): Contexto {
  return { config: saludsync, db, canal: canalSimulado, secreto, urlBase, ahora: () => new Date() };
}

export function proveedorDesdeEntorno(): ProveedorIA | null {
  const { IA_URL, IA_MODELO, IA_CLAVE } = process.env;
  return IA_URL && IA_MODELO ? crearProveedor({ url: IA_URL, modelo: IA_MODELO, clave: IA_CLAVE }) : null;
}

let listoPara = '';

/** Prepara la base y extiende la agenda una vez por día. Repetirlo no cambia nada. */
export async function preparar(ctx: Contexto): Promise<void> {
  const hoy = fechaLocal(ctx.ahora(), ctx.config.zonaHoraria);
  if (listoPara === hoy) return;
  if (!listoPara) {
    const [hay] = await ctx.db.consultar(`select to_regclass('turnos.limites') as tabla`);
    if (!hay!.tabla) await ctx.db.ejecutarScript(ESQUEMA);
  }
  await generarAgenda(ctx);
  await sembrarDemo(ctx);
  listoPara = hoy;
}
