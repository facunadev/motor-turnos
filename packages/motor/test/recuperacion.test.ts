import assert from 'node:assert/strict';
import { it } from 'node:test';
import { prepararTexto, recuperar, similitud } from '@turnos/motor';
import type { ProveedorEmbeddings } from '@turnos/motor';
import { cancha, escenario } from './ayuda.ts';

/** Vectores a mano: [clima, dinero]. Alcanza para probar la mecánica sin un modelo. */
function falso(modelo: string) {
  const pedidos: string[][] = [];
  let falla = false;
  const proveedor: ProveedorEmbeddings = {
    modelo,
    async vectorizar(textos) {
      pedidos.push(textos);
      if (falla) throw new Error('caído');
      return { tokens: 5, vectores: textos.map((t) => [/llueve|tormenta/i.test(t) ? 1 : 0.1, /pag|plata/i.test(t) ? 1 : 0.1]) };
    },
  };
  return { proveedor, pedidos, caer: () => { falla = true; } };
}

it('encuentra por significado, indexa una sola vez y si falla sigue por palabras', async () => {
  const e = await escenario(0);
  try {
    const f = falso('falso-1');
    const ids = async (consulta: string, umbral = 0.8) => (await recuperar(e, { embeddings: f.proveedor, umbral }, consulta)).map((d) => d.id);
    // Ninguna palabra coincide con el texto sobre la lluvia.
    assert.deepEqual((await recuperar(e, {}, 'tormenta')).map((d) => d.id), []);
    assert.deepEqual(await ids('tormenta'), ['lluvia']);
    assert.deepEqual(await ids('plata'), ['pagos']);
    assert.deepEqual(f.pedidos.map((p) => p.length), [2, 1, 1]);
    assert.equal((await e.db.consultar('select 1 from turnos.vectores')).length, 2);
    assert.equal((await e.db.consultar(`select 1 from turnos.ia_registros where operacion = 'buscar_textos'`)).length, 2);

    // Al cambiar un texto se recalcula solo ese.
    e.config = { ...cancha, conocimiento: [cancha.conocimiento[0]!, { ...cancha.conocimiento[1]!, texto: 'Se paga con QR.' }] };
    await ids('plata');
    assert.deepEqual(f.pedidos.slice(3).map((p) => p.length), [1, 1]);

    f.caer();
    assert.deepEqual(await ids('llueve'), ['lluvia']);
  } finally { await e.db.cerrar(); }
});

it('agrega la marca que espera cada modelo', () => {
  assert.equal(prepararTexto('nomic-embed-text:latest', 'consulta', 'hola'), 'search_query: hola');
  assert.equal(prepararTexto('nomic-embed-text:latest', 'documento', 'hola'), 'search_document: hola');
  assert.equal(prepararTexto('otro', 'consulta', 'hola'), 'hola');
});

it('similitud', () => {
  assert.equal(similitud([1, 0], [2, 0]), 1);
  assert.equal(similitud([1, 0], [0, 3]), 0);
  assert.throws(() => similitud([1], [1, 2]));
});
