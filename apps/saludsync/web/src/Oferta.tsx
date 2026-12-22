import { useEffect, useState } from 'react';
import { api, ErrorApi } from './api.ts';
import { Aviso, DatosTurno, Fecha, Marca, useDatos } from './comun.tsx';

const CIERRE = {
  aceptada: 'Este turno ya es tuyo.',
  perdida: 'Otra persona confirmó primero. Seguís en la lista de espera.',
  vencida: 'El plazo para confirmar terminó. Seguís en la lista de espera.',
};

export function Oferta({ token }: { token: string }) {
  const { datos, error, recargar } = useDatos(() => api.oferta(token), [token]);
  const [ahora, setAhora] = useState(Date.now());
  const [enviando, setEnviando] = useState(false);
  const [falla, setFalla] = useState('');

  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const restan = datos ? Math.max(0, Math.floor((Date.parse(datos.vence) - ahora) / 1000)) : 0;
  const estado = datos && datos.estado === 'disponible' && restan === 0 ? 'vencida' : datos?.estado;

  async function confirmar() {
    setEnviando(true);
    setFalla('');
    try { await api.aceptarOferta(token); }
    catch (e) { if (!['oferta_perdida', 'oferta_vencida'].includes((e as ErrorApi).codigo)) setFalla((e as Error).message); }
    recargar();
    setEnviando(false);
  }

  return (
    <>
      <header className="barra"><Marca /></header>
      <main className="oferta">
        {error && <Aviso tipo="error">{error}</Aviso>}
        {datos && (
          <>
            <h1>{estado === 'disponible' ? 'Se liberó un turno' : estado === 'aceptada' ? 'Turno confirmado' : 'Este turno ya no está disponible'}</h1>
            <div className="tarjeta"><Fecha inicio={datos.cupo.inicio} /><DatosTurno turno={datos.cupo} /></div>
            {estado === 'disponible' ? (
              <>
                <p>Es para la primera persona que confirme. Quedan <strong className="reloj">{Math.floor(restan / 60)}:{String(restan % 60).padStart(2, '0')}</strong>.</p>
                {falla && <Aviso tipo="error">{falla}</Aviso>}
                <button className="principal grande" onClick={confirmar} disabled={enviando}>{enviando ? 'Confirmando…' : 'Confirmar turno'}</button>
                <p className="suave">Si no te sirve, no hace falta que hagas nada: seguís en la lista de espera.</p>
              </>
            ) : <p>{CIERRE[estado!]}</p>}
          </>
        )}
        <a href="/">Ir a mis turnos</a>
      </main>
    </>
  );
}
