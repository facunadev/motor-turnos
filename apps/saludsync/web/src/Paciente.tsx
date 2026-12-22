import { useEffect, useState } from 'react';
import { api, type Cupo, type Franja, type Negocio, type Persona, type Reserva } from './api.ts';
import { Agenda } from './Agenda.tsx';
import { Asistente } from './Asistente.tsx';
import { Aviso, cuando, DatosTurno, Fecha, NOMBRE_FRANJA, useDatos } from './comun.tsx';
import { Ordenes } from './Ordenes.tsx';
import { Mensajes } from './Mensajes.tsx';

/** Acciones que comparten la agenda y el asistente: las dos pasan por la misma API. */
export interface Acciones {
  reservar(cupo: Cupo, origen: 'web' | 'asistente'): Promise<void>;
  cancelar(reserva: Reserva): Promise<void>;
  anotarse(servicioId: string, servicio: string, franja: Franja): Promise<void>;
}

type Vista = 'turnos' | 'asistente' | 'ordenes' | 'mensajes';

export function Paciente({ negocio, persona }: { negocio: Negocio; persona: Persona }) {
  const [vista, setVista] = useState<Vista>('turnos');
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [version, setVersion] = useState(0);
  const reservas = useDatos(api.reservas, [version]);
  const esperas = useDatos(api.esperas, [version]);
  const mensajes = useDatos(api.mensajes, [version]);

  // Los avisos de la lista de espera pueden llegar en cualquier momento.
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) mensajes.recargar(); }, 10_000);
    return () => clearInterval(t);
  }, []);

  async function hacer(accion: () => Promise<string>) {
    try { setAviso({ tipo: 'ok', texto: await accion() }); }
    catch (e) { setAviso({ tipo: 'error', texto: (e as Error).message }); throw e; }
    finally { setVersion((v) => v + 1); }
  }
  const acciones: Acciones = {
    reservar: (cupo, origen) => hacer(async () => {
      const r = await api.reservar(cupo.id, origen);
      return `Turno confirmado: ${r.servicio}, ${cuando(r.inicio)}.`;
    }),
    cancelar: (r) => hacer(async () => {
      const { avisados } = await api.cancelar(r.reservaId);
      return avisados > 0
        ? `Turno cancelado. Le avisamos a ${avisados === 1 ? 'una persona' : `${avisados} personas`} de la lista de espera.`
        : 'Turno cancelado.';
    }),
    anotarse: (id, nombre, franja) => hacer(async () => {
      await api.anotarse(id, franja);
      return `Quedaste en la lista de espera de ${nombre}. Te avisamos en Mensajes si se libera un turno.`;
    }),
  };

  const sinLeer = mensajes.datos?.filter((m) => !m.leido).length ?? 0;
  const pestana = (v: Vista, texto: string, clase = '') => (
    <button className={clase} aria-current={vista === v ? 'page' : undefined} onClick={() => setVista(v)}>{texto}</button>
  );

  return (
    <div className={`paciente vista-${vista}`}>
      <nav className="pestanas" aria-label="Secciones">
        {pestana('turnos', 'Turnos')}
        {pestana('asistente', 'Asistente', 'solo-movil')}
        {pestana('ordenes', 'Órdenes')}
        <button aria-current={vista === 'mensajes' ? 'page' : undefined} onClick={() => setVista('mensajes')}>
          Mensajes{sinLeer > 0 && <span className="contador">{sinLeer}<span className="oculto"> sin leer</span></span>}
        </button>
      </nav>

      <main className="principal-col">
        {aviso && <Aviso tipo={aviso.tipo} alCerrar={() => setAviso(null)}>{aviso.texto}</Aviso>}
        {vista === 'mensajes' ? (
          <Mensajes mensajes={mensajes.datos} error={mensajes.error} alLeer={mensajes.recargar} />
        ) : vista === 'ordenes' ? (
          <Ordenes negocio={negocio} version={mensajes.datos?.length ?? 0} />
        ) : (
          <>
            <section aria-labelledby="proximos">
              <h2 id="proximos">Tus próximos turnos</h2>
              {reservas.error && <Aviso tipo="error">{reservas.error}</Aviso>}
              {reservas.datos?.length === 0 && <p className="suave">Todavía no tenés turnos. Elegí uno abajo o pedíselo a {negocio.asistente}.</p>}
              <ul className="lista">
                {reservas.datos?.map((r) => <TarjetaReserva key={r.reservaId} reserva={r} negocio={negocio} alCancelar={acciones.cancelar} />)}
              </ul>
              {esperas.datos && esperas.datos.length > 0 && (
                <ul className="esperas" aria-label="Listas de espera">
                  {esperas.datos.map((e) => (
                    <li key={e.id}>
                      <span>En lista de espera: <strong>{e.servicio}</strong>, {NOMBRE_FRANJA[e.franja]}</span>
                      <button className="enlace" onClick={() => hacer(async () => { await api.dejarEspera(e.id); return `Saliste de la lista de espera de ${e.servicio}.`; }).catch(() => {})}>Salir de la lista</button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <Agenda negocio={negocio} acciones={acciones} version={version} />
          </>
        )}
      </main>

      <Asistente negocio={negocio} persona={persona} acciones={acciones} />
    </div>
  );
}

export function TarjetaReserva({ reserva, negocio, alCancelar }: { reserva: Reserva; negocio: Negocio; alCancelar: Acciones['cancelar'] }) {
  const [paso, setPaso] = useState<'ver' | 'confirmar' | 'enviando'>('ver');
  return (
    <li className="tarjeta">
      <Fecha inicio={reserva.inicio} />
      <DatosTurno turno={reserva} extra={reserva.estado === 'suspendida' && <span><span className="etiqueta suspendida">Suspendido</span> <span className="suave chico">El profesional no atiende por ahora.</span></span>} />
      <div className="acciones">
        {!reserva.cancelable ? (
          <span className="suave chico">Faltan menos de {negocio.horasMinimasCancelacion} h: para cancelar, llamá a la sede.</span>
        ) : paso === 'ver' ? (
          <button className="secundario" onClick={() => setPaso('confirmar')}>Cancelar turno</button>
        ) : (
          <>
            <button className="peligro" disabled={paso === 'enviando'} onClick={() => { setPaso('enviando'); alCancelar(reserva).catch(() => setPaso('ver')); }}>
              {paso === 'enviando' ? 'Cancelando…' : 'Sí, cancelar'}
            </button>
            <button className="secundario" disabled={paso === 'enviando'} onClick={() => setPaso('ver')}>Conservarlo</button>
          </>
        )}
      </div>
    </li>
  );
}
