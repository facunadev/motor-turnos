import { useEffect } from 'react';
import { api, type Mensaje } from './api.ts';
import { Aviso, cuando } from './comun.tsx';

export function Mensajes({ mensajes, error, alLeer }: { mensajes: Mensaje[] | null; error: string; alLeer: () => void }) {
  const sinLeer = mensajes?.some((m) => !m.leido) ?? false;
  useEffect(() => {
    if (!sinLeer) return;
    const t = setTimeout(() => api.leidos().then(alLeer, () => {}), 1500);
    return () => clearTimeout(t);
  }, [sinLeer]);

  return (
    <section aria-labelledby="mensajes">
      <h2 id="mensajes">Mensajes</h2>
      <p className="suave">Simulan los avisos por WhatsApp. No se envía nada a ningún teléfono. Pendiente implementar envío por WhatsApp.</p>
      {error && <Aviso tipo="error">{error}</Aviso>}
      {mensajes?.length === 0 && <p>Acá vas a ver las confirmaciones y los turnos que se liberen.</p>}
      <ol className="bandeja">
        {mensajes?.toReversed().map((m) => (
          <li key={m.id} className={m.leido ? '' : 'nuevo'}>
            <p>{m.texto}</p>
            {m.enlace && <a className="boton oferta-boton" href={new URL(m.enlace, location.href).pathname}>Ver el turno</a>}
            <time className="suave chico" dateTime={m.creado}>{cuando(m.creado)}</time>
          </li>
        ))}
      </ol>
    </section>
  );
}
