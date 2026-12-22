import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  aceptarOferta, anotarse, bandeja, buscarCupos, cancelar, fechaLegible, generarAgenda, ingresar, misEsperas,
  misReservas, reservar, sumarMinutos, verOferta,
} from '@turnos/motor';
import { cancha, codigo, escenario, LUNES, type Escenario } from './ayuda.ts';

const token = (enlace: string | null) => enlace!.split('/oferta/')[1]!;

async function ultimaOferta(e: Escenario, persona: number) {
  return token((await bandeja(e, persona)).findLast((m) => m.enlace)!.enlace);
}

async function con(fn: (e: Escenario) => Promise<void>) {
  const e = await escenario();
  try { await fn(e); } finally { await e.db.cerrar(); }
}

describe('agenda', () => {
  let e: Escenario;
  before(async () => { e = await escenario(); });
  after(() => e.db.cerrar());

  it('arma los horarios en hora local y respeta la anticipación mínima', async () => {
    const cupos = await buscarCupos(e, { servicioId: 'padel', hasta: '2027-01-04' });
    // Son las 08:30 y hace falta 1 hora: el de las 09:00 ya no se ofrece.
    assert.deepEqual(cupos.map((c) => fechaLegible(c.inicio, cancha.zonaHoraria)), [
      'lunes 4 de enero, 10:00', 'lunes 4 de enero, 11:00', 'lunes 4 de enero, 18:00', 'lunes 4 de enero, 19:00',
    ]);
  });
  it('filtra por franja', async () => {
    const tarde = await buscarCupos(e, { servicioId: 'padel', hasta: '2027-01-04', franja: 'tarde' });
    assert.equal(tarde.length, 2);
  });
  it('generarla otra vez no duplica nada', async () => {
    const antes = await buscarCupos(e, { servicioId: 'padel' });
    await generarAgenda(e);
    assert.deepEqual(await buscarCupos(e, { servicioId: 'padel' }), antes);
  });
  it('rechaza un servicio inexistente', () =>
    assert.rejects(buscarCupos(e, { servicioId: 'tenis' }), codigo('servicio_inexistente')));
});

describe('reservas', () => {
  it('si muchos piden el mismo cupo a la vez, uno solo lo consigue', () => con(async (e) => {
    const [cupo] = await buscarCupos(e, { servicioId: 'padel', desde: '2027-01-06' });
    const r = await Promise.allSettled(e.personas.map((p) => reservar(e, p, cupo!.id)));
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    for (const x of r) if (x.status === 'rejected') codigo('cupo_ocupado')(x.reason);
  }));

  it('no permite dos turnos superpuestos ni pasarse del máximo', () => con(async (e) => {
    const [ana] = e.personas as [number];
    const padel = await buscarCupos(e, { servicioId: 'padel', desde: '2027-01-06' });
    const futbol = await buscarCupos(e, { servicioId: 'futbol', desde: '2027-01-06' });
    await reservar(e, ana, padel[0]!.id); // 09:00 a 10:00
    await assert.rejects(reservar(e, ana, futbol[0]!.id), codigo('superpuesta')); // 09:30
    await reservar(e, ana, padel[1]!.id);
    await reservar(e, ana, padel[2]!.id);
    await assert.rejects(reservar(e, ana, padel[3]!.id), codigo('demasiadas_reservas'));
  }));

  it('no deja cancelar turnos ajenos ni fuera de término, salvo al equipo', () => con(async (e) => {
    const [ana, beto] = e.personas as [number, number];
    const cupos = await buscarCupos(e, { servicioId: 'padel' });
    const hoy = await reservar(e, ana, cupos[0]!.id);
    await assert.rejects(cancelar(e, hoy.reservaId, { personaId: beto }), codigo('reserva_inexistente'));
    await assert.rejects(cancelar(e, hoy.reservaId, { personaId: ana }), codigo('cancelacion_tardia'));
    await cancelar(e, hoy.reservaId, 'equipo');
    await assert.rejects(cancelar(e, hoy.reservaId, 'equipo'), codigo('ya_cancelada'));
    assert.deepEqual(await misReservas(e, ana), []);
  }));
});

describe('lista de espera', () => {
  async function liberar(e: Escenario) {
    const [ana, ...otros] = e.personas as [number, ...number[]];
    const [cupo] = await buscarCupos(e, { servicioId: 'padel', desde: '2027-01-06' });
    const r = await reservar(e, ana, cupo!.id);
    for (const p of otros) await anotarse(e, p, 'padel', 'cualquiera');
    const { avisados } = await cancelar(e, r.reservaId, { personaId: ana });
    return { ana, otros, cupo: cupo!, avisados };
  }

  it('avisa a los que esperan y se queda con el turno el primero que confirma', () => con(async (e) => {
    const { ana, otros, cupo, avisados } = await liberar(e);
    assert.equal(avisados, 3);
    // Mientras se ofrece, no aparece en la agenda ni se puede reservar por afuera.
    assert.ok(!(await buscarCupos(e, { servicioId: 'padel' })).some((c) => c.id === cupo.id));
    await assert.rejects(reservar(e, ana, cupo.id), codigo('cupo_ofrecido'));

    const tokens = await Promise.all(otros.map((p) => ultimaOferta(e, p)));
    const r = await Promise.allSettled(tokens.map((t) => aceptarOferta(e, t)));
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    for (const x of r) if (x.status === 'rejected') codigo('oferta_perdida')(x.reason);

    const ganador = r.findIndex((x) => x.status === 'fulfilled');
    assert.equal((await misReservas(e, otros[ganador]!)).length, 1);
    assert.equal((await misEsperas(e, otros[ganador]!)).length, 0);
    const perdedor = otros[(ganador + 1) % 3]!;
    assert.equal((await misEsperas(e, perdedor)).length, 1);
    // Confirmar dos veces el mismo enlace no reserva de nuevo.
    assert.equal((await aceptarOferta(e, tokens[ganador]!)).id, cupo.id);
  }));

  it('si nadie confirma a tiempo, el cupo vuelve a la agenda', () => con(async (e) => {
    const { otros, cupo } = await liberar(e);
    const t = await ultimaOferta(e, otros[0]!);
    e.reloj.t = sumarMinutos(LUNES, 21);
    assert.equal((await verOferta(e, t)).estado, 'vencida');
    await assert.rejects(aceptarOferta(e, t), codigo('oferta_vencida'));
    assert.ok((await buscarCupos(e, { servicioId: 'padel' })).some((c) => c.id === cupo.id));
  }));

  it('rechaza enlaces alterados', () => con(async (e) => {
    const { otros } = await liberar(e);
    const [cuerpo, firma] = (await ultimaOferta(e, otros[0]!)).split('.') as [string, string];
    const datos = JSON.parse(Buffer.from(cuerpo, 'base64url').toString());
    const falso = Buffer.from(JSON.stringify({ ...datos, oferta: datos.oferta + 1 })).toString('base64url');
    await assert.rejects(aceptarOferta(e, `${falso}.${firma}`), codigo('enlace_invalido'));
    await assert.rejects(aceptarOferta(e, 'cualquier-cosa'), codigo('enlace_invalido'));
  }));

  it('solo avisa a quien puede en esa franja', () => con(async (e) => {
    const [ana, beto, caro] = e.personas as [number, number, number];
    const [cupo] = await buscarCupos(e, { servicioId: 'padel', desde: '2027-01-06', franja: 'manana' });
    const r = await reservar(e, ana, cupo!.id);
    await anotarse(e, beto, 'padel', 'tarde');
    await anotarse(e, caro, 'padel', 'manana');
    assert.equal((await cancelar(e, r.reservaId, { personaId: ana })).avisados, 1);
    assert.equal((await bandeja(e, beto)).length, 0);
  }));
});

it('el ingreso no distingue entre documento inexistente y PIN equivocado', () => con(async (e) => {
  assert.equal((await ingresar(e, '1', '1234')).nombre, 'Persona 1');
  await assert.rejects(ingresar(e, '1', '0000'), codigo('ingreso_invalido'));
  await assert.rejects(ingresar(e, '999', '1234'), codigo('ingreso_invalido'));
}));
