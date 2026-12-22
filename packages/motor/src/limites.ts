import type { Contexto } from './contexto.ts';
import { ErrorTurnos } from './errores.ts';

/**
 * Límite de peticiones por clave (una IP, una persona). La cuenta vive en la base
 * y no en memoria porque en serverless cada pedido puede caer en otro proceso.
 */
export async function limitar({ db, ahora }: Contexto, clave: string, maximo: number, segundos: number): Promise<void> {
  const t = ahora().getTime();
  const ventana = new Date(Math.floor(t / (segundos * 1000)) * segundos * 1000);
  const [fila] = await db.consultar<{ cuenta: number }>(
    `insert into turnos.limites (clave, ventana) values ($1, $2)
     on conflict (clave, ventana) do update set cuenta = turnos.limites.cuenta + 1
     returning cuenta`,
    [clave, ventana],
  );
  if (fila!.cuenta === 1) {
    await db.consultar('delete from turnos.limites where clave = $1 and ventana < $2', [clave, ventana]);
  }
  if (fila!.cuenta > maximo) {
    const espera = Math.ceil((ventana.getTime() + segundos * 1000 - t) / 1000);
    throw new ErrorTurnos('demasiados_pedidos', `Hiciste muchos pedidos seguidos. Probá de nuevo en ${espera} segundos.`, 429);
  }
}
