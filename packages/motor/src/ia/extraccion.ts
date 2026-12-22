import { z } from 'zod';
import type { Contexto } from '../contexto.ts';
import type { ProveedorIA } from './proveedor.ts';
import { IANoDisponible, LIMITES_IA, llamarIA, type LimitesIA } from './registro.ts';

/**
 * Lee una imagen y devuelve datos con la forma del esquema, o falla.
 * La respuesta se valida siempre: pedirle un formato al modelo no lo garantiza.
 */
export async function extraerDeImagen<T extends z.ZodType>(
  ctx: Contexto,
  opciones: { proveedor: ProveedorIA | null; limites?: Partial<LimitesIA> },
  pedido: { operacion: string; instrucciones: string; imagen: Buffer; tipo: string; esquema: T },
): Promise<z.infer<T>> {
  if (!opciones.proveedor) throw new IANoDisponible('Sin modelo configurado');
  const { mensaje } = await llamarIA(ctx, opciones.proveedor, { ...LIMITES_IA, ...opciones.limites }, pedido.operacion, {
    mensajes: [
      { role: 'system', content: pedido.instrucciones },
      { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:${pedido.tipo};base64,${pedido.imagen.toString('base64')}` } }] },
    ],
    esquema: z.toJSONSchema(pedido.esquema),
  });
  try {
    const texto = typeof mensaje.content === 'string' ? mensaje.content : '';
    // Algunos modelos envuelven el JSON en un bloque de código.
    return pedido.esquema.parse(JSON.parse(texto.replace(/^\s*```(?:json)?|```\s*$/g, '')));
  } catch (e) {
    throw new IANoDisponible('El modelo devolvió datos con otro formato', { cause: e });
  }
}
