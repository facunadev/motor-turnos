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

let preparado: { dia: string; tarea: Promise<void> } | null = null;

/** Prepara la base y extiende la agenda una vez por día. Repetirlo no cambia nada. */
export function preparar(ctx: Contexto): Promise<void> {
  const dia = fechaLocal(ctx.ahora(), ctx.config.zonaHoraria);
  if (preparado?.dia !== dia) {
    const tarea = (async () => {
      const [hay] = await ctx.db.consultar(`select to_regclass('turnos.limites') as tabla`);
      if (!hay!.tabla) await ctx.db.ejecutarScript(ESQUEMA);
      await generarAgenda(ctx);
      await sembrarDemo(ctx);
    })();
    preparado = { dia, tarea };
    // Si falla (por ejemplo, la base no responde) el próximo pedido lo intenta de nuevo.
    tarea.catch(() => { preparado = null; });
  }
  return preparado.tarea;
}
