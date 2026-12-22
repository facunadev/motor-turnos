import assert from 'node:assert/strict';
import { after, before, it } from 'node:test';
import { crearDbLocal, type Contexto } from '@turnos/motor';
import { crearApp } from '../servidor/app.ts';
import { crearContexto, preparar } from '../servidor/arranque.ts';

let ctx: Contexto;
let app: ReturnType<typeof crearApp>;

before(async () => {
  ctx = crearContexto(await crearDbLocal(), 'secreto-de-prueba', 'http://localhost');
  // Lunes a las 08:00: siempre hay turnos a más de 24 horas.
  ctx.ahora = () => new Date('2027-01-04T11:00:00Z');
  await preparar(ctx);
  app = crearApp({ ctx, ia: { proveedor: null }, ip: () => '10.0.0.1', produccion: true });
});
after(() => ctx.db.cerrar());

async function pedir(metodo: string, ruta: string, opciones: { cookie?: string; cuerpo?: unknown; origen?: string } = {}) {
  const r = await app.request(`http://localhost/api${ruta}`, {
    method: metodo,
    headers: {
      'content-type': 'application/json',
      ...(opciones.cookie ? { cookie: opciones.cookie } : {}),
      ...(opciones.origen ? { origin: opciones.origen } : {}),
    },
    body: opciones.cuerpo === undefined ? undefined : JSON.stringify(opciones.cuerpo),
  });
  return { estado: r.status, datos: (await r.json()) as any, cookie: r.headers.get('set-cookie') ?? '' };
}

async function entrar(documento: string, pin: string) {
  const r = await pedir('POST', '/sesion', { cuerpo: { documento, pin } });
  assert.equal(r.estado, 200);
  assert.match(r.cookie, /HttpOnly/i);
  assert.match(r.cookie, /Secure/i);
  return r.cookie.split(';')[0]!;
}

it('sin sesión o con una sesión alterada no se accede a nada', async () => {
  assert.equal((await pedir('GET', '/reservas')).estado, 401);
  const cookie = await entrar('10000001', '1111');
  assert.equal((await pedir('GET', '/reservas', { cookie: `${cookie}x` })).estado, 401);
  assert.equal((await pedir('POST', '/sesion', { cuerpo: { documento: '10000001', pin: '0000' } })).estado, 401);
});

it('un paciente no entra al panel ni cancela turnos ajenos; el equipo sí', async () => {
  const marta = await entrar('10000001', '1111');
  const julian = await entrar('10000002', '2222');
  const equipo = await entrar('90000001', '9999');
  assert.equal((await pedir('GET', '/equipo/agenda', { cookie: marta })).estado, 403);

  const cupos = (await pedir('GET', '/cupos?servicio=cardiologia', { cookie: marta })).datos;
  const reserva = await pedir('POST', '/reservas', { cookie: marta, cuerpo: { cupoId: cupos.at(-1).id } });
  assert.equal(reserva.estado, 201);
  assert.equal((await pedir('POST', '/reservas', { cookie: julian, cuerpo: { cupoId: cupos.at(-1).id } })).estado, 409);
  const ruta = `/reservas/${reserva.datos.reservaId}/cancelar`;
  assert.equal((await pedir('POST', ruta, { cookie: julian })).estado, 404);
  assert.equal((await pedir('GET', '/equipo/agenda', { cookie: equipo })).datos[0].persona, 'Marta Benítez');

  // Recorrido completo: cancelar avisa a quienes esperan y el enlace del mensaje reserva.
  assert.equal((await pedir('POST', ruta, { cookie: marta })).datos.avisados, 2);
  const enlace = (await pedir('GET', '/mensajes', { cookie: julian })).datos.at(-1).enlace as string;
  const token = enlace.split('/oferta/')[1];
  assert.equal((await pedir('GET', `/ofertas/${token}`)).datos.estado, 'disponible');
  assert.equal((await pedir('POST', `/ofertas/${token}`)).estado, 200);
  assert.equal((await pedir('GET', '/reservas', { cookie: julian })).datos.length, 1);
});

it('rechaza datos inválidos y pedidos de otros sitios sin mostrar errores internos', async () => {
  const cookie = await entrar('10000001', '1111');
  const malo = await pedir('POST', '/reservas', { cookie, cuerpo: { cupoId: "1; drop table" } });
  assert.deepEqual([malo.estado, malo.datos.codigo], [400, 'datos_invalidos']);
  assert.equal((await pedir('POST', '/chat', { cookie, cuerpo: { texto: 'hola' }, origen: 'https://otro.com' })).estado, 403);
  assert.equal((await pedir('POST', '/chat', { cookie, cuerpo: { texto: 'hola' }, origen: 'null' })).estado, 403);
});

it('el asistente contesta emergencias con texto fijo y corta el abuso', async () => {
  const cookie = await entrar('10000003', '3333');
  const r = await pedir('POST', '/chat', { cookie, cuerpo: { texto: 'Tengo un dolor fuerte en el pecho' } });
  assert.equal(r.datos.modo, 'fijo');
  assert.match(r.datos.texto, /107/);
  let estado = 0;
  for (let i = 0; i < 15; i++) estado = (await pedir('POST', '/chat', { cookie, cuerpo: { texto: 'hola' } })).estado;
  assert.equal(estado, 429);
});
