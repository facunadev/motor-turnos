import { crearDbPostgres } from '@turnos/motor';
import { crearContexto, leerCertificado } from './arranque.ts';

function exigir(nombre: string): string {
  const v = process.env[nombre];
  if (!v) throw new Error(`Falta la variable de entorno ${nombre}`);
  return v;
}

// Se crea una vez por instancia y se reutiliza entre pedidos.
const db = crearDbPostgres(exigir('DATABASE_URL'), { max: 3, ssl: { rejectUnauthorized: true, ca: leerCertificado(process.env.DATABASE_CA) } });
export const ctx = crearContexto(db, exigir('SECRETO'), process.env.URL ?? '');
