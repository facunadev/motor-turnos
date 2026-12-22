import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  anotarse, bandeja, buscarCupos, buscarPersona, cancelar, crearPersona, crearRecurso, desactivarRecurso, desactivarUsuario,
  editarRecurso, editarUsuario, generarAgenda, ingresar, listarRecursos, listarUsuarios, misReservas, reactivarRecurso, reactivarUsuario, reservar,
} from '@turnos/motor';
import { codigo, escenario, type Escenario } from './ayuda.ts';

async function con(fn: (e: Escenario) => Promise<void>) {
  const e = await escenario();
  try { await fn(e); } finally { await e.db.cerrar(); }
}
const estados = async (e: Escenario, persona: number) => (await misReservas(e, persona)).map((r) => r.estado);
const ultimo = async (e: Escenario, persona: number) => (await bandeja(e, persona)).at(-1)?.texto ?? '';

it('la baja de una persona avisa si tiene turnos, los suspende y al reactivarla vuelven', () => con(async (e) => {
  const [ana, beto, caro] = e.personas as [number, number, number];
  const [martes, , , miercoles] = await buscarCupos(e, { servicioId: 'padel', desde: '2027-01-05' });
  await reservar(e, ana, martes!.id);
  await reservar(e, ana, miercoles!.id);
  await anotarse(e, caro, 'padel', 'cualquiera');

  await assert.rejects(desactivarUsuario(e, ana, false), (x: Error) => codigo('tiene_turnos')(x) && /2 turnos próximos: martes 5 de enero, .* \(Cancha 1\); miércoles/.test(x.message));
  assert.deepEqual(await estados(e, ana), ['confirmada', 'confirmada']); // sin confirmar no cambia nada

  assert.deepEqual(await desactivarUsuario(e, ana, true), { suspendidos: 2 });
  assert.deepEqual(await estados(e, ana), ['suspendida', 'suspendida']);
  assert.equal(await buscarPersona(e, ana), null); // corta la sesión abierta
  await assert.rejects(ingresar(e, '1', '1234'), codigo('cuenta_inactiva'));
  await assert.rejects(ingresar(e, '1', '0000'), codigo('ingreso_invalido')); // sin el PIN no revela la baja
  await assert.rejects(reservar(e, beto, martes!.id), codigo('cupo_ocupado')); // conserva el lugar
  assert.ok(!(await buscarCupos(e, { servicioId: 'padel' })).some((c) => c.id === martes!.id));
  assert.equal(await ultimo(e, caro), ''); // no se ofrece a la lista de espera

  e.reloj.t = new Date('2027-01-05T18:00:00Z'); // el turno del martes ya pasó
  assert.deepEqual(await reactivarUsuario(e, ana), { recuperados: 1 });
  assert.deepEqual(await estados(e, ana), ['confirmada']);
}));

it('la baja de quien atiende suspende sus turnos, avisa y retira sus horarios', () => con(async (e) => {
  const [ana, beto] = e.personas as [number, number];
  const cupos = await buscarCupos(e, { servicioId: 'padel', desde: '2027-01-06' });
  await reservar(e, ana, cupos[0]!.id);
  await reservar(e, beto, cupos[1]!.id);
  await assert.rejects(desactivarRecurso(e, 'p1', false), codigo('tiene_turnos'));
  assert.deepEqual(await desactivarRecurso(e, 'p1', true), { suspendidos: 2 });
  assert.match(await ultimo(e, ana), /Cancha 1 no atiende por ahora/);
  assert.deepEqual(await buscarCupos(e, { servicioId: 'padel' }), []);
  await assert.rejects(reservar(e, ana, cupos[2]!.id), codigo('recurso_inactivo'));
  await generarAgenda(e); // la carga inicial no lo vuelve a activar
  assert.deepEqual(await buscarCupos(e, { servicioId: 'padel' }), []);

  await cancelar(e, (await misReservas(e, beto))[0]!.reservaId, { personaId: beto }); // puede soltar un turno suspendido
  // Con las dos partes de baja, el turno vuelve recién cuando están las dos.
  assert.deepEqual(await desactivarUsuario(e, ana, false), { suspendidos: 0 });
  assert.deepEqual(await reactivarRecurso(e, 'p1'), { recuperados: 0 });
  assert.deepEqual(await reactivarUsuario(e, ana), { recuperados: 1 });
  assert.deepEqual(await estados(e, ana), ['confirmada']);
  assert.ok((await buscarCupos(e, { servicioId: 'padel' })).some((c) => c.id === cupos[1]!.id));
}));

it('una baja y reservas simultáneas no dejan turnos confirmados sin quien atienda', () => con(async (e) => {
  const cupos = await buscarCupos(e, { servicioId: 'padel', desde: '2027-01-06' });
  await Promise.allSettled([
    ...e.personas.slice(0, 2).map((p, i) => reservar(e, p, cupos[i]!.id)),
    desactivarRecurso(e, 'p1', true),
    ...e.personas.slice(2).map((p, i) => reservar(e, p, cupos[i + 2]!.id)),
  ]);
  // Si una reserva entró justo antes, la baja la suspende o pide confirmar y no se aplica.
  const { activo } = (await listarRecursos(e)).find((r) => r.id === 'p1')!;
  const todos = (await Promise.all(e.personas.map((p) => estados(e, p)))).flat();
  if (!activo) assert.ok(todos.every((x) => x === 'suspendida'), JSON.stringify(todos));
}));

it('alta y modificación de usuarios', () => con(async (e) => {
  await assert.rejects(crearPersona(e, { documento: '1', nombre: 'Repetida', pin: '1234' }), codigo('documento_repetido'));
  const nueva = await crearPersona(e, { documento: '55', nombre: 'Nueva', pin: '1234' });
  await editarUsuario(e, nueva.id, { nombre: 'Eva', rol: 'cliente' });
  assert.equal((await ingresar(e, '55', '1234')).nombre, 'Eva'); // sin PIN nuevo, sigue el anterior
  const [cupo] = await buscarCupos(e, { servicioId: 'padel' });
  const r = await reservar(e, nueva.id, cupo!.id);
  await assert.rejects(editarUsuario(e, nueva.id, { nombre: 'Eva', rol: 'equipo' }), codigo('tiene_turnos'));
  await cancelar(e, r.reservaId, 'equipo');
  await editarUsuario(e, nueva.id, { nombre: 'Eva', rol: 'equipo', pin: '9876' });
  assert.equal((await ingresar(e, '55', '9876')).rol, 'equipo');
  assert.equal((await listarUsuarios(e)).length, 5);
  await assert.rejects(editarUsuario(e, 999, { nombre: 'Nadie', rol: 'cliente' }), codigo('usuario_inexistente'));
}));

it('alta y modificación de quien atiende', () => con(async (e) => {
  const datos = { nombre: 'Cancha 3', servicioId: 'padel', lugar: 'Sede Sur', agenda: [{ dias: [6], desde: '10:00', hasta: '12:00' }] };
  await assert.rejects(crearRecurso(e, { ...datos, agenda: [{ dias: [6], desde: '10:00', hasta: '10:30' }] }), codigo('horario_invalido'));
  const id = await crearRecurso(e, datos);
  const sabado = () => buscarCupos(e, { servicioId: 'padel', desde: '2027-01-09', hasta: '2027-01-09' });
  assert.deepEqual((await sabado()).map((c) => c.recurso), ['Cancha 3', 'Cancha 3']);
  await editarRecurso(e, id, { nombre: 'Cancha techada', lugar: 'Sede Sur' });
  assert.equal((await sabado())[0]!.recurso, 'Cancha techada');
}));
