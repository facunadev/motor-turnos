import type { Db } from './db.ts';
import type { Canal } from './mensajeria.ts';
import type { ConfigNegocio, Cupo } from './tipos.ts';

export interface Contexto {
  config: ConfigNegocio;
  db: Db;
  canal: Canal;
  /** Recibe los envíos en curso para no demorar la respuesta. Sin esto, se los espera. */
  enSegundoPlano?: (envio: Promise<void>) => void;
  /** Clave para firmar los enlaces de la lista de espera. */
  secreto: string;
  /** Dirección pública de la app, para armar enlaces. */
  urlBase: string;
  ahora: () => Date;
}

export interface FilaCupo {
  id: number;
  servicio_id: string;
  recurso: string;
  lugar: string;
  inicio: Date;
  fin: Date;
}

/** Columnas y unión que arman un FilaCupo a partir de turnos.cupos c. */
export const COLUMNAS_CUPO = 'c.id, c.servicio_id, c.inicio, c.fin, rec.nombre as recurso, rec.lugar';
export const UNIR_RECURSO = 'join turnos.recursos rec on rec.negocio_id = c.negocio_id and rec.id = c.recurso_id';

export function aCupo(config: ConfigNegocio, f: FilaCupo): Cupo {
  return {
    id: f.id,
    servicioId: f.servicio_id,
    servicio: nombreServicio(config, f.servicio_id),
    recurso: f.recurso,
    lugar: f.lugar,
    inicio: new Date(f.inicio).toISOString(),
    fin: new Date(f.fin).toISOString(),
  };
}

export function nombreServicio(config: ConfigNegocio, id: string): string {
  return config.servicios.find((s) => s.id === id)?.nombre ?? id;
}
