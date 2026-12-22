import { useState, type FormEvent, type ReactNode } from 'react';
import { api, ErrorApi, type Negocio, type RecursoAdmin, type Rol, type UsuarioAdmin } from './api.ts';
import { Aviso, useDatos } from './comun.tsx';

type Tipo = 'usuarios' | 'profesionales';
interface Resultado { tipo: 'ok' | 'error'; texto: string }

const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const ROLES: Record<Rol, string> = { cliente: 'Paciente', equipo: 'Recepción', admin: 'Administración' };
const HABILES = [1, 2, 3, 4, 5, 6];
const turnos = (n: number) => (n === 1 ? '1 turno próximo' : `${n} turnos próximos`);
const horario = (agenda: RecursoAdmin['agenda']) => agenda.map((b) => `${b.dias.map((d) => DIAS[d]).join(', ')} de ${b.desde} a ${b.hasta}`).join('; ');

export function Administracion({ negocio }: { negocio: Negocio }) {
  const [tipo, setTipo] = useState<Tipo>('usuarios');
  const [creando, setCreando] = useState(false);
  const [aviso, setAviso] = useState<Resultado | null>(null);
  const usuarios = useDatos(api.usuarios);
  const profesionales = useDatos(api.profesionales);
  const lista = tipo === 'usuarios' ? usuarios : profesionales;

  function terminar(resultado: Resultado) {
    setAviso(resultado);
    setCreando(false);
    lista.recargar();
  }

  return (
    <section>
      <div className="titulo-accion">
        <h2>Usuarios y profesionales</h2>
        {!creando && <button className="principal" onClick={() => { setCreando(true); setAviso(null); }}>{tipo === 'usuarios' ? 'Agregar usuario' : 'Agregar profesional'}</button>}
      </div>
      <div className="opciones chicas" role="group" aria-label="Qué administrar">
        {([['usuarios', 'Usuarios'], ['profesionales', 'Profesionales']] as const).map(([v, t]) => (
          <button key={v} aria-pressed={tipo === v} onClick={() => { setTipo(v); setCreando(false); setAviso(null); }}>{t}</button>
        ))}
      </div>
      {aviso && <Aviso tipo={aviso.tipo} alCerrar={() => setAviso(null)}>{aviso.texto}</Aviso>}
      {lista.error && <Aviso tipo="error">{lista.error}</Aviso>}
      {creando && (tipo === 'usuarios'
        ? <FormUsuario alTerminar={terminar} alSalir={() => setCreando(false)} />
        : <AltaProfesional negocio={negocio} alTerminar={terminar} alSalir={() => setCreando(false)} />)}
      <ul className="lista">
        {tipo === 'usuarios'
          ? usuarios.datos?.map((u) => (
            <Ficha key={u.id} tipo={tipo} id={u.id} nombre={u.nombre} activo={u.activa} cantidad={u.turnos} fija={u.protegida} alTerminar={terminar}
              detalle={`Documento ${u.documento}`} etiqueta={ROLES[u.rol]}
              editar={(salir) => <FormUsuario usuario={u} alTerminar={terminar} alSalir={salir} />} />
          ))
          : profesionales.datos?.map((p) => (
            <Ficha key={p.id} tipo={tipo} id={p.id} nombre={p.nombre} activo={p.activo} cantidad={p.turnos} alTerminar={terminar}
              detalle={`${p.lugar} · ${horario(p.agenda)}`} etiqueta={negocio.servicios.find((s) => s.id === p.servicioId)?.nombre ?? p.servicioId}
              editar={(salir) => <EditarProfesional profesional={p} alTerminar={terminar} alSalir={salir} />} />
          ))}
      </ul>
    </section>
  );
}

function Ficha({ tipo, id, nombre, detalle, etiqueta, activo, cantidad, fija, editar, alTerminar }: {
  tipo: Tipo; id: number | string; nombre: string; detalle: string; etiqueta: string; activo: boolean; cantidad: number; fija?: boolean;
  editar: (salir: () => void) => ReactNode; alTerminar: (r: Resultado) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [advertencia, setAdvertencia] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function hacer(accion: () => Promise<string>) {
    setEnviando(true);
    try { alTerminar({ tipo: 'ok', texto: await accion() }); setAdvertencia(''); }
    catch (e) {
      // El servidor avisa que hay turnos y espera la confirmación.
      if (e instanceof ErrorApi && e.codigo === 'tiene_turnos') setAdvertencia(e.message);
      else alTerminar({ tipo: 'error', texto: (e as Error).message });
    } finally { setEnviando(false); }
  }
  const baja = (confirmar: boolean) => hacer(async () => {
    const { suspendidos } = await api.baja(tipo, id, confirmar);
    return `${nombre}: baja registrada.${suspendidos > 0 ? ` Turnos suspendidos: ${suspendidos}.` : ''}`;
  });
  const reactivar = () => hacer(async () => {
    const { recuperados } = await api.reactivar(tipo, id);
    return `${nombre}: reactivación registrada.${recuperados > 0 ? ` Turnos recuperados: ${recuperados}.` : ''}`;
  });

  return (
    <li className={`tarjeta usuario${activo ? '' : ' inactivo'}`}>
      <div className="datos-turno">
        <span><strong>{nombre}</strong> <span className="etiqueta">{etiqueta}</span>{!activo && <> <span className="etiqueta suspendida">De baja</span></>}</span>
        <span className="suave">{detalle}</span>
        {cantidad > 0 && <span className="suave">{turnos(cantidad)}{activo ? '' : ', en pausa'}</span>}
      </div>
      <div className="acciones">
        {!editando && !advertencia && (
          <>
            <button aria-label={`Editar a ${nombre}`} onClick={() => setEditando(true)}>Editar</button>
            {!fija && (activo
              ? <button aria-label={`Dar de baja a ${nombre}`} disabled={enviando} onClick={() => baja(false)}>Dar de baja</button>
              : <button aria-label={`Reactivar a ${nombre}`} disabled={enviando} onClick={reactivar}>Reactivar</button>)}
          </>
        )}
      </div>
      {advertencia && (
        <div className="baja" role="alert">
          <p>{advertencia}</p>
          <div className="fila">
            <button className="peligro" disabled={enviando} onClick={() => baja(true)}>Dar de baja y suspender</button>
            <button disabled={enviando} onClick={() => setAdvertencia('')}>Volver</button>
          </div>
        </div>
      )}
      {editando && editar(() => setEditando(false))}
    </li>
  );
}

/** Envía el formulario y deja el error al lado de los datos, sin perder lo escrito. */
function useEnvio(alTerminar: (r: Resultado) => void, alSalir: () => void) {
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const enviar = (validar: () => string, accion: () => Promise<unknown>, texto: string) => async (e: FormEvent) => {
    e.preventDefault();
    const falla = validar();
    setError(falla);
    if (falla) return;
    setEnviando(true);
    try { await accion(); alTerminar({ tipo: 'ok', texto }); alSalir(); }
    catch (x) { setError((x as Error).message); setEnviando(false); }
  };
  const pie = (
    <>
      {error && <Aviso tipo="error">{error}</Aviso>}
      <div className="fila">
        <button className="principal" disabled={enviando}>{enviando ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" disabled={enviando} onClick={alSalir}>Volver</button>
      </div>
    </>
  );
  return { enviar, pie };
}

interface Cierre { alTerminar: (r: Resultado) => void; alSalir: () => void }

function FormUsuario({ usuario, alTerminar, alSalir }: Cierre & { usuario?: UsuarioAdmin }) {
  const [nombre, setNombre] = useState(usuario?.nombre ?? '');
  const [documento, setDocumento] = useState('');
  const [rol, setRol] = useState<Rol>(usuario?.rol ?? 'cliente');
  const [pin, setPin] = useState('');
  const { enviar, pie } = useEnvio(alTerminar, alSalir);
  const validar = () => {
    if (nombre.trim().length < 2) return 'Escribí el nombre.';
    if (!usuario && !/^\d{6,10}$/.test(documento)) return 'El documento va solo con números, entre 6 y 10.';
    if (!(usuario && !pin) && !/^\d{4,8}$/.test(pin)) return 'El PIN tiene entre 4 y 8 números.';
    return '';
  };
  const guardar = () => usuario
    ? api.editarUsuario(usuario.id, { nombre, rol, pin: pin || undefined })
    : api.crearUsuario({ nombre, documento, rol, pin });

  return (
    <form className="ficha" noValidate onSubmit={enviar(validar, guardar, usuario ? `${nombre}: cambios guardados.` : `${nombre}: usuario creado. Ya puede ingresar.`)}>
      <h3>{usuario ? 'Editar usuario' : 'Usuario nuevo'}</h3>
      {usuario?.protegida && <p className="suave chico">Esta cuenta garantiza el acceso a Administración: conserva su PIN y su rol, y no se puede dar de baja.</p>}
      {!usuario && <p className="suave chico">Usá datos inventados: el sitio es público.</p>}
      <div className="dos">
        <label>Nombre<input value={nombre} maxLength={80} autoComplete="off" onChange={(e) => setNombre(e.target.value)} /></label>
        {!usuario && <label>Documento<input inputMode="numeric" value={documento} maxLength={10} autoComplete="off" onChange={(e) => setDocumento(e.target.value)} /></label>}
        {!usuario?.protegida && <label>Rol
          <select value={rol} onChange={(e) => setRol(e.target.value as Rol)}>{Object.entries(ROLES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
        </label>}
        {!usuario?.protegida && <label>{usuario ? 'PIN nuevo (opcional)' : 'PIN'}<input type="password" inputMode="numeric" value={pin} maxLength={8} autoComplete="new-password" onChange={(e) => setPin(e.target.value)} /></label>}
      </div>
      {pie}
    </form>
  );
}

function EditarProfesional({ profesional: p, alTerminar, alSalir }: Cierre & { profesional: RecursoAdmin }) {
  const [nombre, setNombre] = useState(p.nombre);
  const [lugar, setLugar] = useState(p.lugar);
  const { enviar, pie } = useEnvio(alTerminar, alSalir);
  const validar = () => (nombre.trim().length < 2 || lugar.trim().length < 2 ? 'Completá el nombre y el lugar.' : '');
  return (
    <form className="ficha" noValidate onSubmit={enviar(validar, () => api.editarProfesional(p.id, { nombre, lugar }), `${nombre}: cambios guardados.`)}>
      <h3>Editar profesional</h3>
      <div className="dos">
        <label>Nombre<input value={nombre} maxLength={80} onChange={(e) => setNombre(e.target.value)} /></label>
        <label>Lugar<input value={lugar} maxLength={80} onChange={(e) => setLugar(e.target.value)} /></label>
      </div>
      <p className="suave chico">La especialidad y los horarios se definen al crearlo. Para cambiarlos, dalo de baja y creá otro.</p>
      {pie}
    </form>
  );
}

function AltaProfesional({ negocio, alTerminar, alSalir }: Cierre & { negocio: Negocio }) {
  const [nombre, setNombre] = useState('');
  const [servicioId, setServicio] = useState(negocio.servicios[0]!.id);
  const [lugar, setLugar] = useState('');
  const [dias, setDias] = useState<number[]>([]);
  const [desde, setDesde] = useState('09:00');
  const [hasta, setHasta] = useState('12:00');
  const { enviar, pie } = useEnvio(alTerminar, alSalir);
  const validar = () => {
    if (nombre.trim().length < 2 || lugar.trim().length < 2) return 'Completá el nombre y el lugar.';
    if (dias.length === 0) return 'Elegí al menos un día.';
    return desde < hasta ? '' : 'La hora de fin tiene que ser posterior a la de inicio.';
  };
  return (
    <form className="ficha" noValidate onSubmit={enviar(validar, () => api.crearProfesional({ nombre, servicioId, lugar, agenda: [{ dias, desde, hasta }] }), `${nombre}: ya tiene turnos disponibles.`)}>
      <h3>Profesional nuevo</h3>
      <div className="dos">
        <label>Nombre<input value={nombre} maxLength={80} onChange={(e) => setNombre(e.target.value)} /></label>
        <label>Especialidad
          <select value={servicioId} onChange={(e) => setServicio(e.target.value)}>{negocio.servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
        </label>
      </div>
      <label>Lugar<input value={lugar} maxLength={80} placeholder="Sede Central, consultorio 5" onChange={(e) => setLugar(e.target.value)} /></label>
      <fieldset>
        <legend>Días de atención</legend>
        <div className="opciones">
          {HABILES.map((d) => (
            <button key={d} type="button" aria-pressed={dias.includes(d)} onClick={() => setDias((v) => (v.includes(d) ? v.filter((x) => x !== d) : [...v, d].sort()))}>{DIAS[d]}</button>
          ))}
        </div>
      </fieldset>
      <div className="dos">
        <label>Desde<input type="time" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label>Hasta<input type="time" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
      </div>
      {pie}
    </form>
  );
}
