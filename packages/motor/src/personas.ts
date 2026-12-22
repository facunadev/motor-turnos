import type { Contexto } from './contexto.ts';
import { ErrorTurnos } from './errores.ts';
import { CUENTA_INACTIVA } from './reservas.ts';
import { hashearPin, pinCorrecto } from './firma.ts';
import type { Persona, Rol } from './tipos.ts';

export async function crearPersona({ config, db }: Contexto, datos: { documento: string; nombre: string; pin: string; rol?: Rol }): Promise<Persona> {
  const [p] = await db.consultar<Persona>(
    `insert into turnos.personas (negocio_id, documento, nombre, rol, pin_hash) values ($1, $2, $3, $4, $5)
     on conflict (negocio_id, documento) do nothing returning id, nombre, rol`,
    [config.id, datos.documento, datos.nombre, datos.rol ?? 'cliente', await hashearPin(datos.pin)],
  );
  if (!p) throw new ErrorTurnos('documento_repetido', 'Ya hay un usuario con ese documento.');
  return p;
}

// Hash de relleno: así tarda lo mismo si el documento no existe y no se puede adivinar cuáles sí.
const RELLENO = hashearPin('sin-uso');

export async function ingresar({ config, db }: Contexto, documento: string, pin: string): Promise<Persona> {
  const [p] = await db.consultar(
    'select id, nombre, rol, activa, pin_hash from turnos.personas where negocio_id = $1 and documento = $2',
    [config.id, documento],
  );
  const correcto = await pinCorrecto(pin, p?.pin_hash ?? (await RELLENO));
  if (!p || !correcto) throw new ErrorTurnos('ingreso_invalido', 'El documento o el PIN no coinciden.', 401);
  if (!p.activa) throw new ErrorTurnos('cuenta_inactiva', CUENTA_INACTIVA, 403);
  return { id: p.id, nombre: p.nombre, rol: p.rol };
}

/** Solo cuentas activas: una baja corta también las sesiones abiertas. */
export async function buscarPersona({ config, db }: Contexto, id: number): Promise<Persona | null> {
  const [p] = await db.consultar<Persona>('select id, nombre, rol from turnos.personas where negocio_id = $1 and id = $2 and activa', [config.id, id]);
  return p ?? null;
}
