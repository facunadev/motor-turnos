import assert from 'node:assert/strict';
import { after, before, it } from 'node:test';
import { crearDbLocal, type Contexto, type ProveedorIA } from '@turnos/motor';
import { crearApp } from '../servidor/app.ts';
import { revisar } from '../servidor/ordenes.ts';
import { crearContexto, leerCertificado, preparar } from '../servidor/arranque.ts';

let ctx: Contexto;
let respuesta = '';
const modelo: ProveedorIA = {
  modelo: 'falso',
  completar: async () => ({ mensaje: { role: 'assistant', content: respuesta }, tokensEntrada: 1, tokensSalida: 1 }),
};
let app: ReturnType<typeof crearApp>;

before(async () => {
  ctx = crearContexto(await crearDbLocal(), 'secreto-de-prueba', 'http://localhost');
  // Lunes a las 08:00: siempre hay turnos a más de 24 horas.
  ctx.ahora = () => new Date('2027-01-04T11:00:00Z');
  await preparar(ctx);
  app = crearApp({ ctx, ia: { proveedor: null }, vision: { proveedor: modelo }, ip: () => '10.0.0.1', produccion: true });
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

const BUENA = {
  es_orden_medica: true, estudio: 'ecografia_abdominal' as const, diagnostico: 'Dolor abdominal', fecha: '2026-12-20',
  matricula: 'MN 12345', tiene_firma: true, tiene_sello: true,
};
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');

it('las reglas de la orden dan siempre el mismo resultado', () => {
  const textos = (d: object) => revisar({ ...BUENA, ...d }, '2027-01-04').map((a) => a.texto);
  assert.deepEqual(textos({}), []);
  assert.deepEqual(textos({ fecha: '2026-11-05' }), []); // justo 60 días
  assert.deepEqual(textos({ fecha: '2026-11-04' }), ['Se emitió hace más de 60 días.']);
  assert.deepEqual(textos({ fecha: '2027-01-05' }), ['La fecha es posterior a hoy.']);
  assert.deepEqual(textos({ tiene_firma: false, diagnostico: ' ' }), ['Falta el diagnóstico.', 'Falta la firma.']);
});

it('la IA lee la orden, pero la aprueba una persona', async () => {
  const marta = await entrar('10000001', '1111');
  const julian = await entrar('10000002', '2222');
  const equipo = await entrar('90000001', '9999');
  const subir = (imagen = JPG) => pedir('POST', '/ordenes', { cookie: marta, cuerpo: { plan: 'azul', imagen } });

  respuesta = JSON.stringify(BUENA);
  const { estado, datos: orden } = await subir();
  assert.deepEqual([estado, orden.estado, orden.leidaPorIA, orden.alertas], [201, 'en_revision', true, []]);
  assert.equal((await pedir('POST', `/equipo/ordenes/${orden.id}`, { cookie: marta, cuerpo: { aprobar: true, datos: BUENA } })).estado, 403);
  const imagen = (cookie: string) => app.request(`http://localhost/api/ordenes/${orden.id}/imagen`, { headers: { cookie } });
  assert.equal((await imagen(julian)).status, 404);
  assert.equal((await imagen(equipo)).headers.get('content-type'), 'image/jpeg');

  const resolver = (cuerpo: object) => pedir('POST', `/equipo/ordenes/${orden.id}`, { cookie: equipo, cuerpo });
  assert.equal((await resolver({ aprobar: true, datos: { ...BUENA, tiene_firma: false } })).datos.codigo, 'orden_incompleta');
  assert.equal((await resolver({ aprobar: false, datos: BUENA })).datos.codigo, 'falta_motivo');
  assert.equal((await resolver({ aprobar: true, datos: BUENA })).estado, 200);
  assert.equal((await resolver({ aprobar: true, datos: BUENA })).estado, 409);
  assert.match((await pedir('GET', '/mensajes', { cookie: marta })).datos.at(-1).texto, /Aprobamos tu orden/);

  // Respuestas fuera de formato: el trámite sigue, con carga manual.
  for (const mala of ['APROBADA', JSON.stringify({ ...BUENA, estudio: 'cirugia' }), '']) {
    respuesta = mala;
    const r = await subir();
    assert.deepEqual([r.estado, r.datos.leidaPorIA, r.datos.estado], [201, false, 'en_revision']);
  }
  const svg = Buffer.from('<svg onload="alert(1)"/>').toString('base64');
  assert.equal((await subir(svg)).datos.codigo, 'imagen_invalida');
});

it('rearma el certificado aunque el panel cambie los saltos de línea', () => {
  const pem = `-----BEGIN CERTIFICATE-----\n${'A'.repeat(64)}\n${'B'.repeat(20)}\n-----END CERTIFICATE-----\n`;
  const dos = pem + pem;
  for (const forma of [dos, dos.replaceAll('\n', ' '), dos.replaceAll('\n', '\\n'), dos.replaceAll('\n', '\r\n'), dos.replaceAll('\n', ''), `"${dos}"`]) {
    assert.equal(leerCertificado(forma), dos);
  }
  assert.equal(leerCertificado(''), undefined);
  assert.throws(() => leerCertificado('MIIB'), /DATABASE_CA/);
});

it('administración gestiona usuarios y siempre queda una cuenta que administra', async () => {
  const recepcion = await entrar('90000001', '9999');
  const admin = await entrar('90000002', '8888');
  const marta = await entrar('10000001', '1111');
  const alta = { documento: '20000001', nombre: 'Lola Prueba', rol: 'cliente', pin: '4321' };
  for (const cookie of [marta, recepcion]) {
    assert.equal((await pedir('POST', '/admin/usuarios', { cookie, cuerpo: alta })).estado, 403);
    assert.equal((await pedir('GET', '/admin/usuarios', { cookie })).estado, 403);
    assert.equal((await pedir('POST', '/admin/profesionales/ferreyra/baja', { cookie, cuerpo: { confirmar: true } })).estado, 403);
  }
  assert.equal((await pedir('GET', '/equipo/agenda', { cookie: admin })).estado, 200); // también puede lo de Recepción
  assert.equal((await pedir('POST', '/admin/usuarios', { cookie: admin, cuerpo: { ...alta, pin: '1' } })).estado, 400);
  const { estado, datos: lola } = await pedir('POST', '/admin/usuarios', { cookie: admin, cuerpo: alta });
  assert.equal(estado, 201);
  assert.equal((await pedir('POST', '/admin/usuarios', { cookie: admin, cuerpo: alta })).estado, 409);

  const sesion = await entrar('20000001', '4321');
  const [cupo] = (await pedir('GET', '/cupos?servicio=clinica', { cookie: sesion })).datos;
  assert.equal((await pedir('POST', '/reservas', { cookie: sesion, cuerpo: { cupoId: cupo.id } })).estado, 201);
  const baja = (cuerpo: object) => pedir('POST', `/admin/usuarios/${lola.id}/baja`, { cookie: admin, cuerpo });
  assert.equal((await baja({})).datos.codigo, 'tiene_turnos');
  assert.deepEqual((await baja({ confirmar: true })).datos, { suspendidos: 1 });
  assert.equal((await pedir('GET', '/reservas', { cookie: sesion })).estado, 401);
  assert.deepEqual((await pedir('POST', `/admin/usuarios/${lola.id}/reactivar`, { cookie: admin })).datos, { recuperados: 1 });

  const usuarios: { id: number; nombre: string; protegida: boolean; pin_hash?: string }[] = (await pedir('GET', '/admin/usuarios', { cookie: admin })).datos;
  assert.ok(usuarios.every((u) => !('pin_hash' in u)));
  // Siempre queda una cuenta que administra; las demás de prueba son usuarios comunes.
  const protegidas = usuarios.filter((u) => u.protegida);
  assert.equal(protegidas.length, 1);
  const inicial = `/admin/usuarios/${protegidas[0]!.id}`;
  const editar = async (cuerpo: object) => (await pedir('PATCH', inicial, { cookie: admin, cuerpo })).estado;
  assert.equal((await pedir('POST', `${inicial}/baja`, { cookie: admin, cuerpo: { confirmar: true } })).datos.codigo, 'cuenta_protegida');
  assert.equal(await editar({ nombre: 'Administración', rol: 'cliente' }), 403);
  assert.equal(await editar({ nombre: 'Administración', rol: 'admin', pin: '1234' }), 403);
  assert.equal(await editar({ nombre: 'Administración', rol: 'admin' }), 200);

  const ofrecidas = async () => (await pedir('GET', '/negocio')).datos.cuentasDemo.map((c: { documento: string }) => c.documento);
  assert.equal((await ofrecidas()).length, 5);
  const idDe = (nombre: string) => usuarios.find((u) => u.nombre === nombre)!.id;
  await pedir('POST', `/admin/usuarios/${idDe('Carla Medina')}/baja`, { cookie: admin, cuerpo: { confirmar: true } });
  await pedir('PATCH', `/admin/usuarios/${idDe('Julián Sosa')}`, { cookie: admin, cuerpo: { nombre: 'Julián Sosa', rol: 'cliente', pin: '5555' } });
  assert.deepEqual(await ofrecidas(), ['10000001', '90000001', '90000002']); // sin la inactiva ni la que cambió su PIN
});
