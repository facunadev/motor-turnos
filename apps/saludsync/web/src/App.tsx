import { useEffect, useState } from 'react';
import { api, type Negocio, type Persona } from './api.ts';
import { Aviso, Marca } from './comun.tsx';
import { Equipo } from './Equipo.tsx';
import { Ingreso } from './Ingreso.tsx';
import { Oferta } from './Oferta.tsx';
import { Paciente } from './Paciente.tsx';

export function App() {
  const [negocio, setNegocio] = useState<Negocio | null>(null);
  const [persona, setPersona] = useState<Persona | null>(null);
  const [error, setError] = useState('');
  const token = location.pathname.match(/^\/oferta\/([^/]+)$/)?.[1];

  useEffect(() => {
    if (token) return;
    Promise.all([api.negocio(), api.sesion()])
      .then(([n, p]) => { setNegocio(n); setPersona(p); }, (e: Error) => setError(e.message));
  }, [token]);

  if (token) return <Oferta token={token} />;
  if (error) {
    return <main className="centro"><Aviso tipo="error">{error}</Aviso><button onClick={() => location.reload()}>Reintentar</button></main>;
  }
  if (!negocio) return <main className="centro suave" role="status">Cargando…</main>;
  if (!persona) return <Ingreso negocio={negocio} alEntrar={setPersona} />;

  const salir = async () => {
    await api.salir().catch(() => {});
    // Las cuentas de prueba pueden haber cambiado desde Administración.
    await api.negocio().then(setNegocio, () => {});
    setPersona(null);
  };
  return (
    <>
      <header className="barra">
        <Marca />
        <span className="barra-persona">{persona.nombre}</span>
        <button className="enlace claro" onClick={salir}>Salir</button>
      </header>
      {persona.rol !== 'cliente' ? <Equipo negocio={negocio} admin={persona.rol === 'admin'} /> : <Paciente negocio={negocio} persona={persona} />}
    </>
  );
}
