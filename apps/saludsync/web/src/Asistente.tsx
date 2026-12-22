import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, type Cupo, type MensajeChat, type Negocio, type Persona } from './api.ts';
import { cuando, NOMBRE_FRANJA, useDatos } from './comun.tsx';
import type { Acciones } from './Paciente.tsx';

const MAXIMO = 500;
const SUGERENCIAS = ['Necesito un turno con cardiología por la tarde', '¿Qué preparación lleva una ecografía?', '¿Qué turnos tengo?'];

export function Asistente({ negocio, persona, acciones }: { negocio: Negocio; persona: Persona; acciones: Acciones }) {
  const { datos: mensajes, setDatos, error: errorCarga } = useDatos(api.chat);
  const [texto, setTexto] = useState('');
  const [pendiente, setPendiente] = useState<string | null>(null);
  const [error, setError] = useState('');
  const control = useRef<AbortController | null>(null);
  const fin = useRef<HTMLDivElement>(null);

  useEffect(() => { fin.current?.parentElement?.scrollTo({ top: fin.current.offsetTop }); }, [mensajes, pendiente, error]);

  async function enviar(contenido: string) {
    const limpio = contenido.trim();
    if (!limpio || pendiente) return;
    setTexto('');
    setError('');
    setPendiente(limpio);
    control.current = new AbortController();
    const propio: MensajeChat = { id: -Date.now(), autor: 'persona', texto: limpio, tarjetas: [], modo: 'ia', creado: new Date().toISOString() };
    try {
      const respuesta = await api.conversar(limpio, control.current.signal);
      setDatos((m) => [...(m ?? []), propio, respuesta]);
    } catch (e) {
      // Se devuelve el texto a la caja para no tener que escribirlo otra vez.
      setTexto(limpio);
      if (!control.current.signal.aborted) setError((e as Error).message);
    } finally { setPendiente(null); }
  }

  async function reiniciar() {
    try { await api.reiniciarChat(); setDatos([]); setError(''); }
    catch (e) { setError((e as Error).message); }
  }

  return (
    <aside className="chat" aria-label={`Asistente ${negocio.asistente}`}>
      <div className="chat-cabecera">
        <div>
          <strong>{negocio.asistente}</strong>
          <span className="suave chico">{negocio.iaActiva ? 'Asistente con IA. Puede equivocarse.' : 'Modo guiado, sin IA'}</span>
        </div>
        {mensajes && mensajes.length > 0 && <button className="enlace" onClick={reiniciar} disabled={!!pendiente}>Empezar de nuevo</button>}
      </div>

      <div className="chat-mensajes" role="log" aria-live="polite">
        <div className="burbuja asistente">
          Hola, {persona.nombre.split(' ')[0]}. Puedo buscarte un turno, mostrarte los que tenés o decirte qué llevar. No doy consejos médicos.
        </div>
        {errorCarga && <div className="burbuja falla">{errorCarga}</div>}
        {mensajes?.length === 0 && !pendiente && (
          <div className="sugerencias">
            {SUGERENCIAS.map((s) => <button key={s} onClick={() => enviar(s)}>{s}</button>)}
          </div>
        )}
        {mensajes?.map((m) => <Burbuja key={m.id} mensaje={m} negocio={negocio} acciones={acciones} />)}
        {pendiente && (
          <>
            <div className="burbuja persona">{pendiente}</div>
            <div className="burbuja asistente pensando" role="status">
              Buscando… <button className="enlace" onClick={() => control.current?.abort()}>Detener</button>
            </div>
          </>
        )}
        {error && <div className="burbuja falla" role="alert">{error}</div>}
        <div ref={fin} />
      </div>

      <form className="chat-entrada" onSubmit={(e: FormEvent) => { e.preventDefault(); void enviar(texto); }}>
        <label className="oculto" htmlFor="mensaje">Mensaje para {negocio.asistente}</label>
        <textarea id="mensaje" rows={2} maxLength={MAXIMO} value={texto} placeholder="Escribí lo que necesitás"
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void enviar(texto); } }} />
        <button className="principal" disabled={!texto.trim() || !!pendiente}>Enviar</button>
        {texto.length > MAXIMO - 100 && <span className="suave chico">Quedan {MAXIMO - texto.length} caracteres</span>}
      </form>
    </aside>
  );
}

function Burbuja({ mensaje: m, negocio, acciones }: { mensaje: MensajeChat; negocio: Negocio; acciones: Acciones }) {
  return (
    <div className={`burbuja ${m.autor}${m.modo === 'fijo' ? ' urgente' : ''}`}>
      <p>{m.texto}</p>
      {m.tarjetas.map((t) => {
        switch (t.tipo) {
          case 'cupos':
            return <ul key={t.tipo} className="mini">{t.cupos.map((c) => <CupoChat key={c.id} cupo={c} acciones={acciones} />)}</ul>;
          case 'reservas':
            return (
              <ul key={t.tipo} className="mini">
                {t.reservas.map((r) => (
                  <MiniAccion key={r.reservaId} titulo={`${r.servicio}, ${cuando(r.inicio)}${r.estado === 'suspendida' ? ' (suspendido)' : ''}`} detalle={`${r.recurso} · ${r.lugar}`}
                    boton="Cancelar" confirmar="Sí, cancelar" hecho="Cancelado" accion={r.cancelable ? () => acciones.cancelar(r) : null} />
                ))}
              </ul>
            );
          case 'espera':
            return (
              <ul key={t.tipo} className="mini">
                <MiniAccion titulo={`Lista de espera de ${t.servicio}`} detalle={`Aviso para ${NOMBRE_FRANJA[t.franja]}`} boton="Anotarme" hecho="Te anotaste"
                  accion={() => acciones.anotarse(t.servicioId, t.servicio, t.franja)} />
              </ul>
            );
          case 'fuentes':
            return t.fuentes.map((f) => (
              <details key={f.id} className="fuente">
                <summary>Fuente: {f.titulo}</summary>
                <p>{negocio.conocimiento.find((d) => d.id === f.id)?.texto}</p>
              </details>
            ));
        }
      })}
      {m.autor === 'asistente' && m.modo === 'guiado' && negocio.iaActiva && <p className="suave chico">La IA no está disponible en este momento. Te respondí en modo guiado.</p>}
    </div>
  );
}

function CupoChat({ cupo, acciones }: { cupo: Cupo; acciones: Acciones }) {
  return <MiniAccion titulo={cuando(cupo.inicio)} detalle={`${cupo.recurso} · ${cupo.lugar}`} boton="Reservar" confirmar="Confirmar" hecho="Reservado" accion={() => acciones.reservar(cupo, 'asistente')} />;
}

function MiniAccion({ titulo, detalle, boton, confirmar, hecho, accion }: {
  titulo: string; detalle: string; boton: string; confirmar?: string; hecho: string; accion: (() => Promise<void>) | null;
}) {
  const [paso, setPaso] = useState<'inicio' | 'confirmar' | 'enviando' | 'hecho'>('inicio');
  const [error, setError] = useState('');
  async function tocar() {
    if (paso === 'inicio' && confirmar) return setPaso('confirmar');
    setPaso('enviando');
    setError('');
    try { await accion!(); setPaso('hecho'); }
    catch (e) { setError((e as Error).message); setPaso('inicio'); }
  }
  return (
    <li>
      <span><strong>{titulo}</strong><span className="suave chico">{detalle}</span>{error && <span className="texto-error chico" role="alert">{error}</span>}</span>
      {paso === 'hecho' ? <span className="hecho">{hecho}</span> : accion && (
        <button className={paso === 'inicio' ? 'secundario' : 'principal'} disabled={paso === 'enviando'} onClick={tocar} aria-label={`${paso === 'confirmar' ? confirmar : boton}: ${titulo}`}>
          {paso === 'enviando' ? 'Un momento…' : paso === 'confirmar' ? confirmar : boton}
        </button>
      )}
    </li>
  );
}
