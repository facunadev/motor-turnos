import pg from 'pg';

type Fila = Record<string, any>;

export interface Consulta {
  <T extends Fila = Fila>(sql: string, valores?: unknown[]): Promise<T[]>;
}

export interface Db {
  consultar: Consulta;
  /** Ejecuta todo o nada: si algo falla, no queda ningún cambio a medias. */
  transaccion<T>(fn: (q: Consulta) => Promise<T>): Promise<T>;
  ejecutarScript(sql: string): Promise<void>;
  cerrar(): Promise<void>;
}

/** PostgreSQL real (Supabase en producción). */
export function crearDbPostgres(url: string, opciones: { max?: number; ssl?: pg.PoolConfig['ssl'] } = {}): Db {
  const pool = new pg.Pool({
    connectionString: url,
    max: opciones.max ?? 5,
    ssl: opciones.ssl,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10_000,
    query_timeout: 10_000,
  });
  // Sin este manejador, un corte en una conexión inactiva tumba el proceso.
  pool.on('error', (e) => console.error(JSON.stringify({ tipo: 'db', error: e.message })));

  return {
    consultar: async (sql, valores) => (await pool.query(sql, valores)).rows as any,
    async transaccion(fn) {
      const cliente = await pool.connect();
      let roto: Error | undefined;
      try {
        await cliente.query('begin');
        const r = await fn(async (sql, valores) => (await cliente.query(sql, valores)).rows as any);
        await cliente.query('commit');
        return r;
      } catch (e) {
        await cliente.query('rollback').catch((x: Error) => { roto = x; });
        throw e;
      } finally {
        cliente.release(roto);
      }
    },
    ejecutarScript: async (sql) => { await pool.query(sql); },
    cerrar: () => pool.end(),
  };
}

/** PostgreSQL embebido: permite desarrollar y testear sin instalar nada. */
export async function crearDbLocal(carpeta?: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = await PGlite.create(carpeta);
  return {
    consultar: async (sql, valores) => (await db.query(sql, valores as any[])).rows as any,
    transaccion: (fn) =>
      db.transaction((tx) => fn(async (sql, valores) => (await tx.query(sql, valores as any[])).rows as any)) as any,
    ejecutarScript: async (sql) => { await db.exec(sql); },
    cerrar: () => db.close(),
  };
}
