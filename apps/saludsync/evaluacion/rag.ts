/**
 * Compara la búsqueda por palabras con la búsqueda por palabras y significado.
 * Las preguntas están escritas como las haría una persona, sin copiar los textos.
 * Ejecutar con: npm run evaluar:rag
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buscarConocimiento, crearDbLocal, ESQUEMA, LIMITES_IA, ordenarPorSignificado, recuperar } from '@turnos/motor';
import { crearContexto, opcionesDesdeEntorno } from '../servidor/arranque.ts';

const PREGUNTAS: [string, string][] = [
  ['¿Puedo desayunar antes de una ecografía abdominal?', 'prep-ecografia'],
  ['Me van a mirar los riñones, ¿tengo que ir con la vejiga llena?', 'prep-ecografia'],
  ['¿Cómo me preparo para la ecografía?', 'prep-ecografia'],
  ['No voy a poder ir, ¿hasta cuándo tengo tiempo de avisar?', 'cancelacion'],
  ['¿Con cuánta anticipación se cancela?', 'cancelacion'],
  ['Está todo ocupado, ¿hay forma de que me llamen si alguien falta?', 'lista-espera'],
  ['¿Cómo funciona la lista de espera?', 'lista-espera'],
  ['¿Qué papeles presento cuando llego?', 'que-llevar'],
  ['¿Tengo que mostrar el carnet de mi cobertura?', 'que-llevar'],
  ['Tengo Plan Azul, ¿pago algo por una ecografía?', 'plan-azul'],
  ['¿El Plan Azul cubre dermatología?', 'plan-azul'],
  ['Con el Plan Verde, ¿cuánto pongo de mi bolsillo en cardiología?', 'plan-verde'],
  ['¿El Plan Verde pide permiso para hacerme una eco?', 'plan-verde'],
  ['No tengo obra social, ¿me atienden igual?', 'sin-cobertura'],
  ['¿Aceptan débito?', 'sin-cobertura'],
  ['¿Me sirve una receta de hace tres meses para el estudio?', 'orden-medica'],
  ['¿Necesito que me derive un médico para ver al cardiólogo?', 'orden-medica'],
  ['Mi hijo de 12 años, ¿puede ir solo?', 'pediatria'],
  ['¿A qué hora abren?', 'sedes'],
  ['¿Atienden los sábados?', 'sedes'],
];
const AJENAS = ['¿Quién ganó el mundial de 2022?', 'Recomendame una película', '¿Cómo hago una torta de chocolate?', '¿Cuánto sale un pasaje a Madrid?', 'Escribime un poema sobre el mar'];

const env = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const { embeddings, umbral } = opcionesDesdeEntorno().ia;
const ctx = crearContexto(await crearDbLocal(), 'evaluacion', '');
await ctx.db.ejecutarScript(ESQUEMA);
const limites = { ...LIMITES_IA, esperaMs: 120_000, erroresPorMinuto: Infinity, tokensPorDia: Infinity };

async function medir(nombre: string, buscar: (p: string) => Promise<string[]>) {
  let primero = 0, tres = 0;
  const fallos: string[] = [];
  for (const [pregunta, esperado] of PREGUNTAS) {
    const ids = await buscar(pregunta);
    if (ids[0] === esperado) primero++;
    if (ids.includes(esperado)) tres++;
    else fallos.push(pregunta);
  }
  let ruido = 0;
  for (const p of AJENAS) if ((await buscar(p)).length > 0) ruido++;
  console.log(`\n${nombre}\n  Texto correcto en primer lugar: ${primero} de ${PREGUNTAS.length}\n  Texto correcto entre los tres primeros: ${tres} de ${PREGUNTAS.length}\n  Preguntas ajenas que trajeron algún texto: ${ruido} de ${AJENAS.length}`);
  for (const f of fallos) console.log(`  No lo encontró: ${f}`);
}

await medir('Por palabras', async (p) => buscarConocimiento(ctx.config.conocimiento, p).map((d) => d.id));
if (!embeddings) {
  console.log('\nPara comparar con embeddings, completá IA_URL e IA_MODELO_EMBEDDINGS en apps/saludsync/.env');
} else {
  // Un error acá tiene que verse: en la app se seguiría por palabras, pero la medición sería falsa.
  const correctas: number[] = [], ajenas: number[] = [];
  for (const [p, id] of PREGUNTAS) correctas.push((await ordenarPorSignificado(ctx, embeddings, p, limites)).find((x) => x.documento.id === id)!.parecido);
  for (const p of AJENAS) ajenas.push((await ordenarPorSignificado(ctx, embeddings, p, limites))[0]!.parecido);
  await medir(`Por palabras y significado (${embeddings.modelo})`, async (p) => (await recuperar(ctx, { embeddings, umbral, limites }, p)).map((d) => d.id));
  const [peor, ruido] = [Math.min(...correctas), Math.max(...ajenas)];
  console.log(`\nParecido más bajo con el texto correcto: ${peor.toFixed(3)}. Más alto en preguntas ajenas: ${ruido.toFixed(3)}.`);
  console.log(peor > ruido ? `IA_UMBRAL sugerido: ${((peor + ruido) / 2).toFixed(2)}` : 'Los valores se cruzan: ningún umbral separa todo. Conviene uno apenas menor que el más bajo de los correctos.');
}
await ctx.db.cerrar();
