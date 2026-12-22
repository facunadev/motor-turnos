import { AsyncLocalStorage } from 'node:async_hooks';
import { crearDbPostgres } from '@turnos/motor';
import { canalDesdeEntorno, crearContexto, leerCertificado } from './arranque.ts';

function exigir(nombre: string): string {
  const v = process.env[nombre];
  if (!v) throw new Error(`Falta la variable de entorno ${nombre}`);
  return v;
}

// Se crea una vez por instancia y se reutiliza entre pedidos.
const db = crearDbPostgres(exigir('DATABASE_URL'), { max: 3, ssl: { rejectUnauthorized: true, ca: leerCertificado(process.env.DATABASE_CA) } });

/** El pedido en curso. waitUntil deja terminar los envíos después de haber respondido. */
export const pedidoActual = new AsyncLocalStorage<{ waitUntil(tarea: Promise<unknown>): void }>();

export const ctx = crearContexto(db, exigir('SECRETO'), process.env.URL ?? '', {
  canal: canalDesdeEntorno(),
  enSegundoPlano: (envio) => pedidoActual.getStore()?.waitUntil(envio),
});
