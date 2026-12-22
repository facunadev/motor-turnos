import { canalSimulado, crearProveedor, ESQUEMA, fechaLocal, generarAgenda, type Contexto, type Db, type ProveedorIA } from '@turnos/motor';
import { saludsync } from '../negocio.ts';
import { sembrarDemo } from './demo.ts';
import { borrarImagenesViejas, ESQUEMA_ORDENES } from './ordenes.ts';

export function crearContexto(db: Db, secreto: string, urlBase: string): Contexto {
  return { config: saludsync, db, canal: canalSimulado, secreto, urlBase, ahora: () => new Date() };
}

/** IA_MODELO_VISION es opcional: sirve cuando el modelo de chat no lee imágenes. */
export function proveedoresDesdeEntorno(): { chat: ProveedorIA | null; vision: ProveedorIA | null } {
  const { IA_URL: url, IA_MODELO, IA_MODELO_VISION, IA_CLAVE: clave } = process.env;
  const crear = (modelo?: string) => (url && modelo ? crearProveedor({ url, modelo, clave }) : null);
  return { chat: crear(IA_MODELO), vision: crear(IA_MODELO_VISION || IA_MODELO) };
}

let preparado: { dia: string; tarea: Promise<void> } | null = null;

/** Prepara la base y extiende la agenda una vez por día. Repetirlo no cambia nada. */
export function preparar(ctx: Contexto): Promise<void> {
  const dia = fechaLocal(ctx.ahora(), ctx.config.zonaHoraria);
  if (preparado?.dia !== dia) {
    const tarea = (async () => {
      const [hay] = await ctx.db.consultar(`select to_regclass('saludsync.ordenes') as tabla`);
      if (!hay!.tabla) await ctx.db.ejecutarScript(ESQUEMA + ESQUEMA_ORDENES);
      await generarAgenda(ctx);
      await sembrarDemo(ctx);
      await borrarImagenesViejas(ctx);
    })();
    preparado = { dia, tarea };
    // Si falla (por ejemplo, la base no responde) el próximo pedido lo intenta de nuevo.
    tarea.catch(() => { preparado = null; });
  }
  return preparado.tarea;
}
