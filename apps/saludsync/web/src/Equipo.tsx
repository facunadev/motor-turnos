import { useState } from 'react';
import { RevisarOrdenes } from './RevisarOrdenes.tsx';
import { Administracion } from './Administracion.tsx';
import { api, type Negocio, type TurnoEquipo } from './api.ts';
import { Aviso, cuando, DatosTurno, Fecha, NOMBRE_FRANJA, useDatos } from './comun.tsx';

const ORIGEN: Record<string, string> = { web: 'Agenda', asistente: 'Asistente', lista_espera: 'Lista de espera' };

export function Equipo({ negocio, admin }: { negocio: Negocio; admin: boolean }) {
  const [vista, setVista] = useState<'agenda' | 'ordenes' | 'espera' | 'usuarios' | 'ia'>('agenda');
  return (
    <div className="equipo">
      <nav className="pestanas" aria-label="Secciones">
        {([['agenda', 'Turnos'], ['ordenes', 'Órdenes'], ['espera', 'Lista de espera'], ['usuarios', 'Usuarios'], ['ia', 'Uso de IA']] as const).filter(([v]) => admin || v !== 'usuarios').map(([v, t]) => (
          <button key={v} aria-current={vista === v ? 'page' : undefined} onClick={() => setVista(v)}>{t}</button>
        ))}
      </nav>
      <main className="principal-col">
        {vista === 'agenda' ? <Turnos /> : vista === 'ordenes' ? <RevisarOrdenes /> : vista === 'espera' ? <Espera /> : vista === 'usuarios' ? <Administracion negocio={negocio} /> : <UsoIA />}
      </main>
    </div>
  );
}

function Turnos() {
  const { datos, error, recargar } = useDatos(api.equipoAgenda);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  async function cancelar(t: TurnoEquipo) {
    if (!confirm(`¿Cancelar el turno de ${t.persona}? Le va a llegar un aviso.`)) return;
    try {
      const { avisados } = await api.cancelar(t.reservaId);
      setAviso({ tipo: 'ok', texto: `Turno cancelado. Personas avisadas de la lista de espera: ${avisados}.` });
    } catch (e) { setAviso({ tipo: 'error', texto: (e as Error).message }); }
    recargar();
  }
  return (
    <section>
      <h2>Próximos turnos</h2>
      {aviso && <Aviso tipo={aviso.tipo} alCerrar={() => setAviso(null)}>{aviso.texto}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}
      {datos?.length === 0 && <p className="suave">No hay turnos reservados.</p>}
      <ul className="lista">
        {datos?.map((t) => (
          <li key={t.reservaId} className="tarjeta">
            <Fecha inicio={t.inicio} />
            <DatosTurno turno={t} extra={<span>{t.persona} <span className="etiqueta">{ORIGEN[t.origen] ?? t.origen}</span>{t.estado === 'suspendida' && <> <span className="etiqueta suspendida">Suspendido</span></>}</span>} />
            <div className="acciones"><button className="secundario" onClick={() => cancelar(t)}>Cancelar turno</button></div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Espera() {
  const { datos, error } = useDatos(api.equipoEspera);
  return (
    <section>
      <h2>Lista de espera</h2>
      <p className="suave">Al liberarse un turno se avisa a los primeros de cada especialidad, por orden de llegada.</p>
      {error && <Aviso tipo="error">{error}</Aviso>}
      {datos?.length === 0 ? <p>No hay nadie esperando.</p> : (
        <div className="tabla"><table>
          <thead><tr><th>Paciente</th><th>Especialidad</th><th>Prefiere</th><th>Desde</th></tr></thead>
          <tbody>{datos?.map((e) => <tr key={e.id}><td>{e.persona}</td><td>{e.servicio}</td><td>{NOMBRE_FRANJA[e.franja]}</td><td>{cuando(e.creada)}</td></tr>)}</tbody>
        </table></div>
      )}
    </section>
  );
}

function UsoIA() {
  const { datos, error, recargar } = useDatos(api.equipoIA);
  const n = (v: number) => v.toLocaleString('es-AR');
  if (error) return <Aviso tipo="error">{error}</Aviso>;
  if (!datos) return <p className="suave" role="status">Cargando…</p>;
  const { resumen: r, ultimas } = datos;
  return (
    <section>
      <div className="titulo-accion"><h2>Uso de IA, últimos 7 días</h2><button className="secundario" onClick={recargar}>Actualizar</button></div>
      {r.llamadas === 0 ? <p className="suave">Todavía no hubo llamadas al modelo.</p> : (
        <dl className="metricas">
          <div><dt>Llamadas</dt><dd>{n(r.llamadas)}</dd></div>
          <div><dt>Con error</dt><dd>{n(r.errores)}</dd></div>
          <div><dt>Latencia típica (p50)</dt><dd>{n(r.p50 ?? 0)} ms</dd></div>
          <div><dt>Latencia alta (p95)</dt><dd>{n(r.p95 ?? 0)} ms</dd></div>
          <div><dt>Tokens de entrada</dt><dd>{n(r.tokens_entrada)}</dd></div>
          <div><dt>Tokens de salida</dt><dd>{n(r.tokens_salida)}</dd></div>
        </dl>
      )}
      {ultimas.length > 0 && (
        <div className="tabla"><table>
          <caption>Últimas llamadas. No se guarda acá lo que escribió cada persona.</caption>
          <thead><tr><th>Fecha</th><th>Modelo</th><th>Estado</th><th>ms</th><th>Entrada</th><th>Salida</th><th>Detalle</th></tr></thead>
          <tbody>
            {ultimas.map((u) => (
              <tr key={u.id}>
                <td>{cuando(u.creado)}</td><td>{u.modelo}</td>
                <td className={u.estado === 'error' ? 'texto-error' : ''}>{u.estado === 'ok' ? 'Correcta' : 'Error'}</td>
                <td>{n(u.latencia_ms)}</td><td>{n(u.tokens_entrada)}</td><td>{n(u.tokens_salida)}</td><td>{u.detalle}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  );
}
