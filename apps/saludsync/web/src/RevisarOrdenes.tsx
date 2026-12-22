import { useState } from 'react';
import { api, type Datos, type OrdenEquipo } from './api.ts';
import { Aviso, cuando, useDatos } from './comun.tsx';
import { nombrePlan } from './Ordenes.tsx';

const VACIOS: Datos = { es_orden_medica: true, estudio: null, diagnostico: null, fecha: null, matricula: null, tiene_firma: false, tiene_sello: false };
const ESTUDIOS = [
  ['ecografia_abdominal', 'Ecografía abdominal'], ['ecografia_renal', 'Ecografía renal'], ['ecografia_ginecologica', 'Ecografía ginecológica'],
  ['ecografia_tiroidea', 'Ecografía tiroidea'], ['otro', 'Otro estudio'],
] as const;

export function RevisarOrdenes() {
  const { datos, error, recargar } = useDatos(api.equipoOrdenes);
  const [aviso, setAviso] = useState('');
  return (
    <section>
      <h2>Órdenes para revisar</h2>
      <p className="suave">La IA propone los datos. Comparalos con la foto, incluido el nombre del paciente, antes de decidir.</p>
      {aviso && <Aviso tipo="ok" alCerrar={() => setAviso('')}>{aviso}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}
      {datos?.length === 0 && <p>No hay órdenes pendientes.</p>}
      {datos?.map((o) => <Revision key={o.id} orden={o} alResolver={(t) => { setAviso(t); recargar(); }} />)}
    </section>
  );
}

function Revision({ orden: o, alResolver }: { orden: OrdenEquipo; alResolver: (texto: string) => void }) {
  const [d, setD] = useState<Datos>(o.datos ?? VACIOS);
  const [motivo, setMotivo] = useState(o.leidaPorIA ? o.alertas.map((a) => a.texto).join(' ') : '');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const cambiar = (c: Partial<Datos>) => setD({ ...d, ...c });

  async function resolver(aprobar: boolean) {
    setEnviando(true);
    setError('');
    try {
      await api.resolverOrden(o.id, { aprobar, datos: d, motivo });
      alResolver(`Orden de ${o.persona} ${aprobar ? 'aprobada' : 'rechazada'}. Le avisamos por mensaje.`);
    } catch (e) { setError((e as Error).message); setEnviando(false); }
  }

  return (
    <article className="revision" aria-label={`Orden de ${o.persona}`}>
      {o.tieneImagen
        ? <a href={`/api/ordenes/${o.id}/imagen`} target="_blank" rel="noreferrer"><img src={`/api/ordenes/${o.id}/imagen`} alt={`Orden enviada por ${o.persona}. Abrir en grande`} /></a>
        : <p className="suave">La foto se borró al cumplirse el plazo. Rechazala para que la suba otra vez.</p>}
      <div className="revision-datos">
        <div><strong>{o.persona}</strong> <span className="suave">· {nombrePlan(o.plan)} · {cuando(o.creada)}</span></div>
        <p className="chico"><span className="etiqueta">{o.leidaPorIA ? 'Datos leídos por IA' : 'Carga manual'}</span></p>
        {o.alertas.length > 0 && <ul className="puntos alertas">{o.alertas.map((a) => <li key={a.texto}>{a.texto}</li>)}</ul>}
        <label>Estudio
          <select value={d.estudio ?? ''} onChange={(e) => cambiar({ estudio: (e.target.value || null) as Datos['estudio'] })}>
            <option value="">Sin elegir</option>
            {ESTUDIOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select>
        </label>
        <label>Diagnóstico<input maxLength={200} value={d.diagnostico ?? ''} onChange={(e) => cambiar({ diagnostico: e.target.value || null })} /></label>
        <div className="dos">
          <label>Fecha<input type="date" value={d.fecha ?? ''} onChange={(e) => cambiar({ fecha: e.target.value || null })} /></label>
          <label>Matrícula<input maxLength={30} value={d.matricula ?? ''} onChange={(e) => cambiar({ matricula: e.target.value || null })} /></label>
        </div>
        <div className="fila casillas">
          <label><input type="checkbox" checked={d.es_orden_medica} onChange={(e) => cambiar({ es_orden_medica: e.target.checked })} /> Es una orden médica</label>
          <label><input type="checkbox" checked={d.tiene_firma} onChange={(e) => cambiar({ tiene_firma: e.target.checked })} /> Tiene firma</label>
          <label><input type="checkbox" checked={d.tiene_sello} onChange={(e) => cambiar({ tiene_sello: e.target.checked })} /> Tiene sello</label>
        </div>
        <label>Motivo, si no se aprueba<textarea rows={2} maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>
        {error && <Aviso tipo="error">{error}</Aviso>}
        <div className="fila">
          <button className="principal" disabled={enviando} onClick={() => resolver(true)}>Aprobar</button>
          <button className="secundario" disabled={enviando} onClick={() => resolver(false)}>No aprobar</button>
        </div>
      </div>
    </article>
  );
}
