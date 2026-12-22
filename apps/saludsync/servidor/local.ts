import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { crearDbLocal, crearDbPostgres } from '@turnos/motor';
import { crearApp } from './app.ts';
import { canalDesdeEntorno, crearContexto, preparar, opcionesDesdeEntorno } from './arranque.ts';

const env = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);

// Desarrollo: sin configurar nada usa una base embebida que se guarda en .datos/
const carpeta = fileURLToPath(new URL('../.datos/', import.meta.url));
mkdirSync(carpeta, { recursive: true });
const { DATABASE_URL, PORT = '3001', URL_BASE = 'http://localhost:5173' } = process.env;
const db = DATABASE_URL ? crearDbPostgres(DATABASE_URL) : await crearDbLocal(`${carpeta}pg`);
const ctx = crearContexto(db, process.env.SECRETO || 'solo-para-desarrollo', URL_BASE, { canal: canalDesdeEntorno(), enSegundoPlano: () => {} });
await preparar(ctx);

const { ia, vision } = opcionesDesdeEntorno();
const app = crearApp({ ctx, ia,
  vision, produccion: false, ip: (c) => getConnInfo(c).remote.address ?? 'local' });
serve({ fetch: app.fetch, port: Number(PORT), hostname: '127.0.0.1' });
console.log(`API en http://localhost:${PORT} · IA: ${ia.proveedor?.modelo ?? 'sin configurar (modo guiado)'} · Embeddings: ${ia.embeddings?.modelo ?? 'sin configurar (busca por palabras)'} · Avisos: ${ctx.canal.nombre}`);
