import { useEffect, useState, type ReactNode } from 'react';
import type { Cupo, Franja } from './api.ts';

const ZONA = 'America/Argentina/Buenos_Aires';
const formato = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-AR', { timeZone: ZONA, ...o });
const fHora = formato({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fDia = formato({ weekday: 'long', day: 'numeric', month: 'long' });
const fSemana = formato({ weekday: 'short' });
const fNumero = formato({ day: 'numeric' });
const fMes = formato({ month: 'short' });

export const hora = (i: string) => fHora.format(new Date(i));
export const dia = (i: string) => fDia.format(new Date(i)).replace(',', '');
export const cuando = (i: string) => `${dia(i)}, ${hora(i)}`;
export const NOMBRE_FRANJA: Record<Franja, string> = { cualquiera: 'cualquier horario', manana: 'por la mañana', tarde: 'por la tarde' };

/** Hoja de calendario: el día es lo primero que se busca en un turno. */
export function Fecha({ inicio }: { inicio: string }) {
  const d = new Date(inicio);
  return (
    <div className="fecha" aria-hidden="true">
      <span>{fSemana.format(d).replace('.', '')}</span>
      <strong>{fNumero.format(d)}</strong>
      <span>{fMes.format(d).replace('.', '')}</span>
    </div>
  );
}

export function DatosTurno({ turno, extra }: { turno: Cupo; extra?: ReactNode }) {
  return (
    <div className="datos-turno">
      <strong>{turno.servicio}</strong>
      <span>{cuando(turno.inicio)}</span>
      <span className="suave">{turno.recurso} · {turno.lugar}</span>
      {extra}
    </div>
  );
}

export function Marca() {
  return (
    <span className="marca">
      <svg viewBox="0 0 32 20" width="32" height="20" aria-hidden="true">
        <path d="M1 11h7l4-9 6 16 4-7h9" fill="none" stroke="#5EC2FF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      SaludSync
    </span>
  );
}

export function Aviso({ tipo, children, alCerrar }: { tipo: 'error' | 'ok'; children: ReactNode; alCerrar?: () => void }) {
  return (
    <div className={`aviso ${tipo}`} role={tipo === 'error' ? 'alert' : 'status'}>
      <span>{children}</span>
      {alCerrar && <button className="enlace" onClick={alCerrar}>Cerrar</button>}
    </div>
  );
}

/** Carga datos al montar y permite volver a pedirlos. */
export function useDatos<T>(cargar: () => Promise<T>, claves: unknown[] = []) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let vigente = true;
    setError('');
    cargar().then((d) => vigente && setDatos(d), (e: Error) => vigente && setError(e.message));
    return () => { vigente = false; };
  }, [...claves, version]);
  return { datos, error, recargar: () => setVersion((v) => v + 1), setDatos };
}
