import type { Cupo, Documento, Espera, Franja, Mensaje, MensajeChat, Persona, RecursoAdmin, Reserva, Rol, Usuario, VistaOferta } from '@turnos/motor';
import type { Datos, Orden, OrdenEquipo, Plan } from '../../servidor/ordenes.ts';

export type { Datos, Orden, OrdenEquipo, Plan };
export type { Cupo, Espera, Franja, Mensaje, MensajeChat, Persona, RecursoAdmin, Reserva, Rol, VistaOferta };

export type UsuarioAdmin = Usuario & { protegida: boolean };
export interface AltaUsuario { documento: string; nombre: string; rol: Rol; pin: string }
export type AltaProfesional = Pick<RecursoAdmin, 'nombre' | 'servicioId' | 'lugar' | 'agenda'>;

export interface Negocio {
  nombre: string;
  zonaHoraria: string;
  servicios: { id: string; nombre: string }[];
  asistente: string;
  horasMinimasCancelacion: number;
  conocimiento: Documento[];
  iaActiva: boolean;
  cuentasDemo: { documento: string; nombre: string; pin: string; detalle: string }[];
}

export interface TurnoEquipo extends Cupo { reservaId: number; persona: string; origen: string; estado: Reserva['estado'] }
export interface EsperaEquipo { id: number; persona: string; servicio: string; franja: Franja; creada: string }
export interface PanelIA {
  resumen: { llamadas: number; errores: number; tokens_entrada: number; tokens_salida: number; p50: number | null; p95: number | null };
  ultimas: { id: number; operacion: string; modelo: string; estado: 'ok' | 'error'; latencia_ms: number; tokens_entrada: number; tokens_salida: number; detalle: string | null; creado: string }[];
}

export class ErrorApi extends Error {
  readonly codigo: string;
  constructor(mensaje: string, codigo: string) {
    super(mensaje);
    this.codigo = codigo;
  }
}

async function pedir<T>(metodo: string, ruta: string, cuerpo?: unknown, senal?: AbortSignal): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api${ruta}`, {
      method: metodo,
      signal: senal,
      headers: cuerpo === undefined ? {} : { 'content-type': 'application/json' },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
  } catch (e) {
    if (senal?.aborted) throw e;
    throw new ErrorApi('No hay conexión. Revisá internet y probá de nuevo.', 'sin_conexion');
  }
  const datos: any = await r.json().catch(() => undefined);
  if (!r.ok || datos === undefined) throw new ErrorApi(datos?.error ?? 'El servicio no responde. Probá de nuevo en un momento.', datos?.codigo ?? 'sin_servicio');
  return datos;
}

export const api = {
  negocio: () => pedir<Negocio>('GET', '/negocio'),
  sesion: () => pedir<Persona | null>('GET', '/sesion'),
  entrar: (documento: string, pin: string) => pedir<Persona>('POST', '/sesion', { documento, pin }),
  salir: () => pedir('DELETE', '/sesion'),
  cupos: (servicio: string, franja: Franja) => pedir<Cupo[]>('GET', `/cupos?${new URLSearchParams({ servicio, franja })}`),
  reservas: () => pedir<Reserva[]>('GET', '/reservas'),
  reservar: (cupoId: number, origen: 'web' | 'asistente') => pedir<Reserva>('POST', '/reservas', { cupoId, origen }),
  cancelar: (id: number) => pedir<{ avisados: number }>('POST', `/reservas/${id}/cancelar`),
  esperas: () => pedir<Espera[]>('GET', '/espera'),
  anotarse: (servicioId: string, franja: Franja) => pedir('POST', '/espera', { servicioId, franja }),
  dejarEspera: (id: number) => pedir('DELETE', `/espera/${id}`),
  mensajes: () => pedir<Mensaje[]>('GET', '/mensajes'),
  leidos: () => pedir('POST', '/mensajes/leidos'),
  chat: () => pedir<MensajeChat[]>('GET', '/chat'),
  conversar: (texto: string, senal: AbortSignal) => pedir<MensajeChat>('POST', '/chat', { texto }, senal),
  reiniciarChat: () => pedir('DELETE', '/chat'),
  ordenes: () => pedir<Orden[]>('GET', '/ordenes'),
  subirOrden: (plan: Plan, imagen: string) => pedir<Orden>('POST', '/ordenes', { plan, imagen }),
  equipoOrdenes: () => pedir<OrdenEquipo[]>('GET', '/equipo/ordenes'),
  resolverOrden: (id: number, cuerpo: { aprobar: boolean; datos: Datos; motivo: string }) => pedir('POST', `/equipo/ordenes/${id}`, cuerpo),
  oferta: (token: string) => pedir<VistaOferta>('GET', `/ofertas/${token}`),
  aceptarOferta: (token: string) => pedir<Cupo>('POST', `/ofertas/${token}`),
  equipoAgenda: () => pedir<TurnoEquipo[]>('GET', '/equipo/agenda'),
  equipoEspera: () => pedir<EsperaEquipo[]>('GET', '/equipo/espera'),
  usuarios: () => pedir<UsuarioAdmin[]>('GET', '/admin/usuarios'),
  crearUsuario: (d: AltaUsuario) => pedir('POST', '/admin/usuarios', d),
  editarUsuario: (id: number, d: { nombre: string; rol: Rol; pin?: string }) => pedir('PATCH', `/admin/usuarios/${id}`, d),
  profesionales: () => pedir<RecursoAdmin[]>('GET', '/admin/profesionales'),
  crearProfesional: (d: AltaProfesional) => pedir('POST', '/admin/profesionales', d),
  editarProfesional: (id: string, d: { nombre: string; lugar: string }) => pedir('PATCH', `/admin/profesionales/${id}`, d),
  baja: (tipo: 'usuarios' | 'profesionales', id: number | string, confirmar: boolean) =>
    pedir<{ suspendidos: number }>('POST', `/admin/${tipo}/${id}/baja`, { confirmar }),
  reactivar: (tipo: 'usuarios' | 'profesionales', id: number | string) => pedir<{ recuperados: number }>('POST', `/admin/${tipo}/${id}/reactivar`),
  equipoIA: () => pedir<PanelIA>('GET', '/equipo/ia'),
};
