import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, it, mock } from 'node:test';
import { bandeja, buscarCupos, crearCanalEmail, misReservas, reservar } from '@turnos/motor';
import { escenario, type Escenario } from './ayuda.ts';

let responder: 'bien' | 'error' | 'nunca' = 'bien';
const recibidos: { clave?: string; cuerpo: Record<string, any> }[] = [];
const servidor = createServer(async (pedido, respuesta) => {
  let texto = '';
  for await (const parte of pedido) texto += parte;
  recibidos.push({ clave: pedido.headers.authorization, cuerpo: JSON.parse(texto) });
  if (responder === 'nunca') return;
  respuesta.writeHead(responder === 'bien' ? 200 : 403).end('{"message":"solo se puede enviar a casilla@ejemplo.test"}');
});
before(() => new Promise<void>((listo) => { servidor.listen(0, '127.0.0.1', listo); }));
after(() => { servidor.closeAllConnections(); servidor.close(); });
beforeEach(() => { recibidos.length = 0; responder = 'bien'; });

async function con(topeDiario: number, fn: (e: Escenario) => Promise<void>) {
  const e = await escenario();
  const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  e.canal = crearCanalEmail({ clave: 'clave-secreta', de: 'Club <club@ejemplo.test>', para: 'casilla@ejemplo.test', asunto: 'Aviso', topeDiario, url, esperaMs: 300 });
  try { await fn(e); } finally { await e.db.cerrar(); }
}
const estados = async (e: Escenario) => (await e.db.consultar<{ estado: string }>('select estado from turnos.mensajes order by id')).map((m) => m.estado);

it('envía el aviso a la casilla fija y nombra a la persona', () => con(10, async (e) => {
  const [cupo] = await buscarCupos(e, { servicioId: 'padel' });
  await reservar(e, e.personas[0]!, cupo!.id);
  const [{ clave, cuerpo }] = recibidos as [(typeof recibidos)[number]];
  assert.equal(clave, 'Bearer clave-secreta');
  assert.deepEqual(cuerpo.to, ['casilla@ejemplo.test']);
  assert.match(cuerpo.text, /^Aviso para .+:\n\nTurno confirmado: Pádel/);
}));

it('si el email falla o no responde, el turno y el aviso en la app quedan igual', () => con(10, async (e) => {
  const registro = mock.method(console, 'error', () => {});
  const cupos = await buscarCupos(e, { servicioId: 'padel' });
  responder = 'error';
  await reservar(e, e.personas[0]!, cupos[0]!.id);
  responder = 'nunca';
  await reservar(e, e.personas[0]!, cupos[1]!.id);
  assert.equal((await misReservas(e, e.personas[0]!)).length, 2);
  assert.equal((await bandeja(e, e.personas[0]!)).length, 2);
  assert.deepEqual(await estados(e), ['fallido', 'fallido']);
  const escrito = JSON.stringify(registro.mock.calls.map((c) => c.arguments));
  registro.mock.restore();
  assert.match(escrito, /respondió 403/);
  assert.doesNotMatch(escrito, /casilla@|clave-secreta/); // ni la dirección ni la clave van al registro
}));

it('en segundo plano, reservar no espera al email', () => con(10, async (e) => {
  const registro = mock.method(console, 'error', () => {});
  const envios: Promise<void>[] = [];
  e.enSegundoPlano = (p) => { envios.push(p); };
  responder = 'nunca';
  const [cupo] = await buscarCupos(e, { servicioId: 'padel' });
  await reservar(e, e.personas[0]!, cupo!.id);
  assert.deepEqual(await estados(e), ['enviado']); // ya respondió; el envío sigue en curso
  await Promise.all(envios);
  assert.deepEqual(await estados(e), ['fallido']);
  registro.mock.restore();
}));

it('al llegar al tope diario deja de enviar', () => con(1, async (e) => {
  const registro = mock.method(console, 'error', () => {});
  const cupos = await buscarCupos(e, { servicioId: 'padel' });
  await reservar(e, e.personas[0]!, cupos[0]!.id);
  await reservar(e, e.personas[1]!, cupos[1]!.id);
  registro.mock.restore();
  assert.equal(recibidos.length, 1);
  assert.deepEqual(await estados(e), ['enviado', 'fallido']);
}));
