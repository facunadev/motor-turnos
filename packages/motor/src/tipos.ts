/** Todo lo que cambia de un negocio a otro. El motor no conoce ningún rubro. */
export interface ConfigNegocio {
  id: string;
  nombre: string;
  zonaHoraria: string;
  vocabulario: { cliente: string; recurso: string };
  servicios: Servicio[];
  recursos: Recurso[];
  reglas: Reglas;
  conocimiento: Documento[];
  asistente: ConfigAsistente;
}

export interface Servicio {
  id: string;
  nombre: string;
  duracionMin: number;
  /** Palabras con las que la gente nombra este servicio. */
  sinonimos: string[];
}

/** Quien o lo que atiende: una médica, un peluquero, una cancha. */
export interface Recurso {
  id: string;
  nombre: string;
  servicioId: string;
  lugar: string;
  /** dias: 0 = domingo ... 6 = sábado. Horas locales "HH:MM". */
  agenda: { dias: number[]; desde: string; hasta: string }[];
}

export interface Reglas {
  diasVisibles: number;
  anticipacionMinimaMin: number;
  horasMinimasCancelacion: number;
  maxReservasActivas: number;
  oferta: { maxAvisos: number; minutosVigencia: number };
}

export interface Documento {
  id: string;
  titulo: string;
  texto: string;
}

export interface ConfigAsistente {
  nombre: string;
  /** Instrucciones propias del rubro, se suman a las reglas fijas del motor. */
  instrucciones: string;
  /** Situaciones que se responden con un texto fijo, sin pasar por la IA. */
  guardias: { patron: RegExp; respuesta: string }[];
}

export type Franja = 'manana' | 'tarde' | 'cualquiera';
export type Rol = 'cliente' | 'equipo';
export type Origen = 'web' | 'asistente' | 'lista_espera';

export interface Persona {
  id: number;
  nombre: string;
  rol: Rol;
}

export interface Cupo {
  id: number;
  servicioId: string;
  servicio: string;
  recurso: string;
  lugar: string;
  inicio: string;
  fin: string;
}

export interface Reserva extends Cupo {
  reservaId: number;
  estado: 'confirmada' | 'cancelada';
  origen: Origen;
  /** false cuando ya pasó el límite para cancelar sin ayuda. */
  cancelable: boolean;
}

export interface Espera {
  id: number;
  servicioId: string;
  servicio: string;
  franja: Franja;
  creada: string;
}

export interface Mensaje {
  id: number;
  texto: string;
  enlace: string | null;
  creado: string;
  leido: boolean;
}
