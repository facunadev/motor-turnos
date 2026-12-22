import { useState, type FormEvent } from 'react';
import { api, type Negocio, type Persona } from './api.ts';
import { Aviso, Marca } from './comun.tsx';

export function Ingreso({ negocio, alEntrar }: { negocio: Negocio; alEntrar: (p: Persona) => void }) {
  const [documento, setDocumento] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function entrar(doc: string, clave: string) {
    setError('');
    setEnviando(true);
    try { alEntrar(await api.entrar(doc, clave)); }
    catch (e) { setError((e as Error).message); setEnviando(false); }
  }
  function enviar(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6,10}$/.test(documento)) return setError('El documento va solo con números, sin puntos.');
    if (!/^\d{4,8}$/.test(pin)) return setError('El PIN tiene al menos 4 números.');
    void entrar(documento, pin);
  }

  return (
    <div className="ingreso">
      <section className="ingreso-marca">
        <Marca />
        <h1>Tu turno, sin llamar por teléfono.</h1>
        <p>Pedilo por chat o elegilo en la agenda. Si no hay lugar, te avisamos cuando alguien cancela.</p>
      </section>
      <main className="ingreso-form">
        <form onSubmit={enviar} noValidate>
          <h2>Ingresá</h2>
          <label>Documento
            <input inputMode="numeric" autoComplete="username" value={documento} maxLength={10} onChange={(e) => setDocumento(e.target.value)} />
          </label>
          <label>PIN
            <input type="password" inputMode="numeric" autoComplete="current-password" value={pin} maxLength={8} onChange={(e) => setPin(e.target.value)} />
          </label>
          {error && <Aviso tipo="error">{error}</Aviso>}
          <button className="principal" disabled={enviando}>{enviando ? 'Ingresando…' : 'Ingresar'}</button>
        </form>
        <section aria-labelledby="demo">
          <h3 id="demo">Cuentas de prueba</h3>
          <p className="suave">Proyecto educativo: las personas, los profesionales y los turnos son inventados. No cargues datos reales.</p>
          <ul className="cuentas">
            {negocio.cuentasDemo.map((c) => (
              <li key={c.documento}>
                <button onClick={() => entrar(c.documento, c.pin)} disabled={enviando}>
                  <strong>{c.nombre}</strong><span className="suave">{c.detalle}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
