import { useState } from 'react';
import { api, type Cupo, type Franja, type Negocio } from './api.ts';
import { Aviso, cuando, dia, Fecha, hora, useDatos } from './comun.tsx';
import type { Acciones } from './Paciente.tsx';

const DIAS_VISIBLES = 4;

export function Agenda({ negocio, acciones, version }: { negocio: Negocio; acciones: Acciones; version: number }) {
  const [servicio, setServicio] = useState('');
  const [franja, setFranja] = useState<Franja>('cualquiera');
  return (
    <section aria-labelledby="pedir">
      <h2 id="pedir">Pedir un turno</h2>
      <div className="opciones" role="group" aria-label="Especialidad">
        {negocio.servicios.map((s) => (
          <button key={s.id} aria-pressed={servicio === s.id} onClick={() => setServicio(s.id)}>{s.nombre}</button>
        ))}
      </div>
      {servicio && (
        <>
          <div className="opciones chicas" role="group" aria-label="Momento del día">
            {([['cualquiera', 'Todo el día'], ['manana', 'Mañana'], ['tarde', 'Tarde']] as const).map(([v, t]) => (
              <button key={v} aria-pressed={franja === v} onClick={() => setFranja(v)}>{t}</button>
            ))}
          </div>
          <Horarios key={`${servicio}-${franja}`} servicio={negocio.servicios.find((s) => s.id === servicio)!} franja={franja} acciones={acciones} version={version} />
        </>
      )}
    </section>
  );
}

function Horarios({ servicio, franja, acciones, version }: { servicio: { id: string; nombre: string }; franja: Franja; acciones: Acciones; version: number }) {
  const { datos, error, recargar } = useDatos(() => api.cupos(servicio.id, franja), [version]);
  const [elegido, setElegido] = useState<Cupo | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [dias, setDias] = useState(DIAS_VISIBLES);

  if (error) return <><Aviso tipo="error">{error}</Aviso><button className="secundario" onClick={recargar}>Reintentar</button></>;
  if (!datos) return <p className="suave" role="status">Buscando horarios…</p>;

  const porDia = [...Map.groupBy(datos, (c) => dia(c.inicio)).values()];
  const espera = (
    <button className="secundario" onClick={() => acciones.anotarse(servicio.id, servicio.nombre, franja).catch(() => {})}>
      Anotarme en la lista de espera
    </button>
  );
  if (porDia.length === 0) return <div className="vacio"><p>No quedan horarios de {servicio.nombre} en ese momento del día.</p>{espera}</div>;

  return (
    <>
      <ol className="dias">
        {porDia.slice(0, dias).map((cupos) => (
          <li key={cupos[0]!.id}>
            <Fecha inicio={cupos[0]!.inicio} />
            <div>
              {[...Map.groupBy(cupos, (c) => c.recurso)].map(([recurso, lista]) => (
                <div key={recurso} className="grupo">
                  <p><strong>{recurso}</strong> <span className="suave">{lista[0]!.lugar}</span></p>
                  <div className="horas">
                    {lista.map((c) => (
                      <button key={c.id} aria-pressed={elegido?.id === c.id} aria-label={cuando(c.inicio)} onClick={() => setElegido(c)}>{hora(c.inicio)}</button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
      <div className="fila">
        {porDia.length > dias && <button className="secundario" onClick={() => setDias((d) => d + DIAS_VISIBLES)}>Ver más días</button>}
        {espera}
      </div>
      {elegido && (
        <div className="confirmar" role="region" aria-label="Confirmar turno">
          <span><strong>{elegido.servicio}</strong>, {cuando(elegido.inicio)}<br /><span className="suave">{elegido.recurso} · {elegido.lugar}</span></span>
          <div className="fila">
            <button className="principal" disabled={enviando} onClick={async () => {
              setEnviando(true);
              await acciones.reservar(elegido, 'web').catch(() => {});
              setEnviando(false);
              setElegido(null);
            }}>{enviando ? 'Confirmando…' : 'Confirmar turno'}</button>
            <button className="secundario" onClick={() => setElegido(null)}>Volver</button>
          </div>
        </div>
      )}
    </>
  );
}
