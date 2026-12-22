import type { Config, Context } from '@netlify/functions';
import { crearDbPostgres } from '@turnos/motor';
import { crearApp } from '../../servidor/app.ts';
import { crearContexto, preparar, proveedorDesdeEntorno } from '../../servidor/arranque.ts';

function exigir(nombre: string): string {
  const v = process.env[nombre];
  if (!v) throw new Error(`Falta la variable de entorno ${nombre}`);
  return v;
}

// Se crea una vez por instancia y se reutiliza entre pedidos.
const db = crearDbPostgres(exigir('DATABASE_URL'), { max: 3, ssl: { rejectUnauthorized: true, ca: process.env.DATABASE_CA } });
const ctx = crearContexto(db, exigir('SECRETO'), process.env.URL ?? '');
const app = crearApp({
  ctx,
  ia: { proveedor: proveedorDesdeEntorno() },
  produccion: true,
  ip: (c) => (c.env as { ip?: string }).ip ?? 'desconocida',
});

export default async (pedido: Request, contexto: Context) => {
  await preparar(ctx);
  return app.fetch(pedido, { ip: contexto.ip });
};

export const config: Config = { path: '/api/*' };
