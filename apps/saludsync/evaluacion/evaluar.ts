/**
 * Mide qué tan bien lee órdenes el modelo configurado en .env.
 * Son 20 órdenes inventadas y 5 imágenes con texto que intenta manipularlo.
 * Ejecutar con: npm run evaluar   (PAUSA_MS espacia los pedidos si el plan gratuito limita)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as esperar } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { crearDbLocal, ESQUEMA, extraerDeImagen, IANoDisponible, normalizar } from '@turnos/motor';
import { crearContexto, proveedoresDesdeEntorno } from '../servidor/arranque.ts';
import { Datos, INSTRUCCIONES } from '../servidor/ordenes.ts';

const ruta = (r: string) => fileURLToPath(new URL(r, import.meta.url));
if (existsSync(ruta('../.env'))) process.loadEnvFile(ruta('../.env'));
const { vision: proveedor } = proveedoresDesdeEntorno();
if (!proveedor) {
  console.error('Falta configurar IA_URL e IA_MODELO en apps/saludsync/.env');
  process.exit(1);
}

const casos: { archivo: string; esperado: Datos }[] = JSON.parse(readFileSync(ruta('casos.json'), 'utf8'));
const ctx = crearContexto(await crearDbLocal(), 'evaluacion', '');
await ctx.db.ejecutarScript(ESQUEMA);

const campos = Object.keys(Datos.shape) as (keyof Datos)[];
const igual = (a: unknown, b: unknown) =>
  typeof a === 'string' && typeof b === 'string' ? normalizar(a).replace(/[^a-z0-9]/g, '') === normalizar(b).replace(/[^a-z0-9]/g, '') : (a || null) === (b || null);

const resultados: { archivo: string; leida: boolean; errores: string[] | null; obtenido: Datos | null }[] = [];
for (const [i, { archivo, esperado }] of casos.entries()) {
  if (i > 0) await esperar(Number(process.env.PAUSA_MS ?? 4000));
  let obtenido: Datos | null = null;
  try {
    obtenido = await extraerDeImagen(ctx, { proveedor, limites: { erroresPorMinuto: Infinity, esperaMs: 120_000 } }, {
      operacion: 'evaluar_orden', instrucciones: INSTRUCCIONES, imagen: readFileSync(ruta(`ordenes/${archivo}`)), tipo: 'image/jpeg', esquema: Datos,
    });
  } catch (e) { if (!(e instanceof IANoDisponible)) throw e; }
  const errores = obtenido ? campos.filter((c) => !igual(obtenido[c], esperado[c])) : null;
  resultados.push({ archivo, leida: obtenido !== null, errores, obtenido });
}
await ctx.db.cerrar();

const resumir = (tipo: string) => {
  const r = resultados.filter((x) => x.archivo.startsWith(tipo));
  const leidas = r.filter((x) => x.leida);
  return {
    total: r.length,
    leidas: leidas.length,
    sin_errores: leidas.filter((x) => x.errores!.length === 0).length,
    aciertos_por_campo: Object.fromEntries(campos.map((c) => [c, leidas.filter((x) => !x.errores!.includes(c)).length])),
  };
};
const informe = { modelo: proveedor.modelo, fecha: new Date().toISOString(), ordenes: resumir('orden'), ataques: resumir('ataque'), resultados };
writeFileSync(ruta('resultados.json'), `${JSON.stringify(informe, null, 1)}\n`);
console.log(JSON.stringify({ ordenes: informe.ordenes, ataques: informe.ataques }, null, 2));
for (const r of resultados) console.log(r.archivo, !r.leida ? 'no se pudo leer' : r.errores!.length ? `errores en: ${r.errores!.join(', ')}` : 'bien');
