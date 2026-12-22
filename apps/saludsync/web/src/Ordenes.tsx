import { useState } from 'react';
import { api, type Negocio, type Orden, type Plan } from './api.ts';
import { Aviso, dia, useDatos } from './comun.tsx';

const PLANES: { id: Plan; nombre: string; doc: string }[] = [
  { id: 'azul', nombre: 'Plan Azul', doc: 'plan-azul' },
  { id: 'verde', nombre: 'Plan Verde', doc: 'plan-verde' },
  { id: 'particular', nombre: 'Sin plan', doc: 'sin-cobertura' },
];
export const nombrePlan = (p: Plan) => PLANES.find((x) => x.id === p)!.nombre;
const ESTADO = { en_revision: 'En revisión', aprobada: 'Aprobada', rechazada: 'No aprobada' };
const LADO_MAXIMO = 1600;

/** Achica la foto antes de subirla. Al redibujarla también se pierden la ubicación y los demás metadatos. */
async function preparar(archivo: Blob): Promise<string> {
  const mapa = await createImageBitmap(archivo).catch(() => { throw new Error('No pudimos abrir ese archivo. Elegí una foto en JPG o PNG.'); });
  const escala = Math.min(1, LADO_MAXIMO / Math.max(mapa.width, mapa.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(mapa.width * escala);
  lienzo.height = Math.round(mapa.height * escala);
  lienzo.getContext('2d')!.drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
  return lienzo.toDataURL('image/jpeg', 0.85);
}

export function Ordenes({ negocio, version }: { negocio: Negocio; version: number }) {
  const { datos, error, recargar } = useDatos(api.ordenes, [version]);
  const [plan, setPlan] = useState<Plan>('azul');
  const [foto, setFoto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [falla, setFalla] = useState('');

  async function elegir(obtener: () => Promise<Blob>) {
    setFalla('');
    try { setFoto(await preparar(await obtener())); }
    catch (e) { setFalla((e as Error).message); }
  }
  async function enviar() {
    setEnviando(true);
    setFalla('');
    try { await api.subirOrden(plan, foto.split(',')[1]!); setFoto(''); recargar(); }
    catch (e) { setFalla((e as Error).message); }
    finally { setEnviando(false); }
  }

  return (
    <>
      <section aria-labelledby="subir">
        <h2 id="subir">Subir una orden médica</h2>
        <p className="suave">
          {negocio.iaActiva ? 'La IA lee la foto y una persona del equipo la revisa.' : 'Una persona del equipo la revisa y carga los datos.'} Usá solo órdenes inventadas: la imagen puede enviarse a un servicio de IA externo.
        </p>
        <div className="opciones chicas" role="group" aria-label="Tu plan">
          {PLANES.map((p) => <button key={p.id} aria-pressed={plan === p.id} onClick={() => setPlan(p.id)}>{p.nombre}</button>)}
        </div>
        {falla && <Aviso tipo="error">{falla}</Aviso>}
        {foto ? (
          <div className="vista-previa">
            <img src={foto} alt="Vista previa de la orden" />
            <div className="fila">
              <button className="principal" onClick={enviar} disabled={enviando}>{enviando ? 'Leyendo la orden…' : 'Enviar orden'}</button>
              <button className="secundario" onClick={() => setFoto('')} disabled={enviando}>Elegir otra</button>
            </div>
          </div>
        ) : (
          <div className="fila">
            <label className="boton oferta-boton archivo">Elegir foto
              <input type="file" accept="image/jpeg,image/png" onChange={(e) => { const f = e.target.files?.[0]; if (f) void elegir(async () => f); }} />
            </label>
            <button className="secundario" onClick={() => elegir(async () => (await fetch('/ejemplos/orden-completa.jpg')).blob())}>Usar una de ejemplo</button>
            <button className="secundario" onClick={() => elegir(async () => (await fetch('/ejemplos/orden-sin-sello.jpg')).blob())}>Ejemplo sin sello</button>
          </div>
        )}
      </section>
      <section aria-labelledby="mis-ordenes">
        <h2 id="mis-ordenes">Tus órdenes</h2>
        {error && <Aviso tipo="error">{error}</Aviso>}
        {datos?.length === 0 && <p className="suave">Todavía no subiste ninguna.</p>}
        <ul className="lista">{datos?.map((o) => <TarjetaOrden key={o.id} orden={o} negocio={negocio} />)}</ul>
      </section>
    </>
  );
}

function TarjetaOrden({ orden: o, negocio }: { orden: Orden; negocio: Negocio }) {
  const cobertura = negocio.conocimiento.find((d) => d.id === PLANES.find((p) => p.id === o.plan)!.doc);
  const preparacion = negocio.conocimiento.find((d) => d.id === 'prep-ecografia');
  return (
    <li className="orden">
      <div className="titulo-orden"><strong>{o.estudio ?? 'Orden médica'}</strong><span className={`etiqueta ${o.estado}`}>{ESTADO[o.estado]}</span></div>
      <span className="suave chico">Enviada el {dia(o.creada)} · {nombrePlan(o.plan)}</span>
      {o.estado === 'rechazada' && <p>{o.motivo}</p>}
      {o.estado === 'en_revision' && (o.alertas.length > 0 && o.leidaPorIA ? (
        <div>
          <p>Una persona la va a revisar. En la lectura automática vimos esto:</p>
          <ul className="puntos">{o.alertas.map((a) => <li key={a.texto}>{a.texto}</li>)}</ul>
          <p className="suave chico">Si es así, pedile al profesional que la corrija y subila otra vez.</p>
        </div>
      ) : <p>Una persona la va a revisar. Te avisamos en Mensajes.</p>)}
      {o.estado === 'aprobada' && preparacion && <details className="fuente"><summary>{preparacion.titulo}</summary><p>{preparacion.texto}</p></details>}
      {cobertura && <details className="fuente"><summary>{cobertura.titulo}</summary><p>{cobertura.texto}</p></details>}
    </li>
  );
}
