import type { Config, Context } from '@netlify/functions';
import { crearApp } from '../../servidor/app.ts';
import { opcionesDesdeEntorno, preparar } from '../../servidor/arranque.ts';
import { ctx, pedidoActual } from '../../servidor/produccion.ts';

const { ia, vision } = opcionesDesdeEntorno();
const app = crearApp({
  ctx,
  ia,
  vision,
  produccion: true,
  ip: (c) => (c.env as { ip?: string }).ip ?? 'desconocida',
});

export default async (pedido: Request, contexto: Context) => {
  try {
    await preparar(ctx);
  } catch (e) {
    console.error(JSON.stringify({ tipo: 'arranque', error: String(e) }));
    return Response.json({ error: 'El servicio no está disponible. Probá de nuevo en un momento.', codigo: 'sin_base' }, { status: 503 });
  }
  return pedidoActual.run(contexto, () => app.fetch(pedido, { ip: contexto.ip }));
};

export const config: Config = { path: '/api/*' };
