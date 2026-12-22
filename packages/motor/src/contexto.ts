import type { Db } from './db.ts';
import type { Canal } from './mensajeria.ts';
import type { ConfigNegocio, Cupo } from './tipos.ts';

export interface Contexto {
  config: ConfigNegocio;
  db: Db;
  canal: Canal;
  /** Clave para firmar los enlaces de la lista de espera. */
  secreto: string;
  /** Dirección pública de la app, para armar enlaces. */
  urlBase: string;
  ahora: () => Date;
}

export interface FilaCupo {
  id: number;
  servicio_id: string;
  recurso_id: string;
  inicio: Date;
  fin: Date;
}

export function aCupo(config: ConfigNegocio, f: FilaCupo): Cupo {
  const recurso = config.recursos.find((r) => r.id === f.recurso_id);
  return {
    id: f.id,
    servicioId: f.servicio_id,
    servicio: nombreServicio(config, f.servicio_id),
    recurso: recurso?.nombre ?? f.recurso_id,
    lugar: recurso?.lugar ?? '',
    inicio: new Date(f.inicio).toISOString(),
    fin: new Date(f.fin).toISOString(),
  };
}

export function nombreServicio(config: ConfigNegocio, id: string): string {
  return config.servicios.find((s) => s.id === id)?.nombre ?? id;
}
