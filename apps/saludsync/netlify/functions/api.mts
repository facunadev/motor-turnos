import type { Config, Context } from '@netlify/functions';
import { crearDbPostgres } from '@turnos/motor';
import { crearApp } from '../../servidor/app.ts';
import { crearContexto, preparar, proveedoresDesdeEntorno } from '../../servidor/arranque.ts';

function exigir(nombre: string): string {
  const v = process.env[nombre];
  if (!v) throw new Error(`Falta la variable de entorno ${nombre}`);
  return v;
}

// Se crea una vez por instancia y se reutiliza entre pedidos.
const db = crearDbPostgres(exigir('DATABASE_URL'), { max: 3, ssl: { rejectUnauthorized: true, ca: process.env.DATABASE_CA } });
const ctx = crearContexto(db, exigir('SECRETO'), process.env.URL ?? '');
const { chat, vision } = proveedoresDesdeEntorno();
const app = crearApp({
  ctx,
  ia: { proveedor: chat },
  vision: { proveedor: vision },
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
  return app.fetch(pedido, { ip: contexto.ip });
};

export const config: Config = { path: '/api/*' };
