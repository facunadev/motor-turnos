import { createHash } from 'node:crypto';
import type { Contexto } from '../contexto.ts';
import type { Documento } from '../tipos.ts';
import { buscarConocimiento } from './conocimiento.ts';
import type { ProveedorEmbeddings } from './proveedor.ts';
import { IANoDisponible, LIMITES_IA, llamarEmbeddings, type LimitesIA } from './registro.ts';

export interface OpcionesRecuperacion {
  /** null = busca solo por palabras. */
  embeddings?: ProveedorEmbeddings | null;
  /** Parecido mínimo (de 0 a 1) para considerar un texto. Depende del modelo: se elige midiendo. */
  umbral?: number;
  limites?: Partial<LimitesIA>;
}

const UMBRAL = 0.5;
/** Valor habitual de RRF: evita que el primer puesto de una lista pese demasiado. */
const K = 60;

/** Vectores ya leídos o calculados por este proceso. */
const memoria = new Map<string, number[]>();

/**
 * Varios modelos se entrenaron con una marca que distingue la pregunta del texto
 * donde se busca, y sin ella encuentran peor.
 */
export function prepararTexto(modelo: string, tipo: 'consulta' | 'documento', texto: string): string {
  if (/nomic-embed/i.test(modelo)) return `${tipo === 'consulta' ? 'search_query' : 'search_document'}: ${texto}`;
  if (/embeddinggemma|gemini-embedding-2/i.test(modelo)) return tipo === 'consulta' ? `task: search result | query: ${texto}` : `title: none | text: ${texto}`;
  return texto;
}

/** Coseno del ángulo entre dos vectores: 1 es la misma dirección, 0 es sin relación. */
export function similitud(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new Error('Los vectores son de modelos distintos');
  let producto = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    producto += a[i]! * b[i]!;
    na += a[i]! ** 2;
    nb += b[i]! ** 2;
  }
  return na && nb ? producto / Math.sqrt(na * nb) : 0;
}

/** Devuelve el vector de cada documento y calcula solo los que faltan o cambiaron. */
async function vectoresDe(ctx: Contexto, embeddings: ProveedorEmbeddings, limites: LimitesIA): Promise<Map<string, number[]>> {
  const docs = ctx.config.conocimiento.map((d) => {
    const texto = prepararTexto(embeddings.modelo, 'documento', `${d.titulo}\n${d.texto}`);
    const huella = createHash('sha256').update(texto).digest('hex');
    return { id: d.id, texto, huella, clave: `${embeddings.modelo}:${huella}` };
  });
  if (docs.some((d) => !memoria.has(d.clave))) {
    const guardados = await ctx.db.consultar<{ huella: string; vector: number[] }>(
      'select huella, vector from turnos.vectores where negocio_id = $1 and modelo = $2', [ctx.config.id, embeddings.modelo],
    );
    for (const g of guardados) memoria.set(`${embeddings.modelo}:${g.huella}`, g.vector);
  }
  const faltan = docs.filter((d) => !memoria.has(d.clave));
  if (faltan.length > 0) {
    const vectores = await llamarEmbeddings(ctx, embeddings, limites, 'indexar_textos', faltan.map((d) => d.texto));
    for (const [i, d] of faltan.entries()) {
      await ctx.db.consultar(
        `insert into turnos.vectores (negocio_id, documento_id, modelo, huella, vector) values ($1, $2, $3, $4, $5::jsonb)
         on conflict (negocio_id, documento_id, modelo) do update set huella = excluded.huella, vector = excluded.vector`,
        [ctx.config.id, d.id, embeddings.modelo, d.huella, JSON.stringify(vectores[i])],
      );
      memoria.set(d.clave, vectores[i]!);
    }
  }
  return new Map(docs.map((d) => [d.id, memoria.get(d.clave)!]));
}

/** Todos los documentos con su parecido a la consulta, del más al menos parecido. */
export async function ordenarPorSignificado(
  ctx: Contexto, embeddings: ProveedorEmbeddings, consulta: string, limites: LimitesIA = LIMITES_IA,
): Promise<{ documento: Documento; parecido: number }[]> {
  const vectores = await vectoresDe(ctx, embeddings, limites);
  const [v] = await llamarEmbeddings(ctx, embeddings, limites, 'buscar_textos', [prepararTexto(embeddings.modelo, 'consulta', consulta)]);
  return ctx.config.conocimiento
    .map((documento) => ({ documento, parecido: similitud(v!, vectores.get(documento.id)!) }))
    .sort((a, b) => b.parecido - a.parecido);
}

/**
 * La "R" de RAG: encuentra los textos propios que responden una consulta.
 *
 * Combina dos búsquedas. Por palabras acierta con nombres exactos ("Plan Verde");
 * por significado, cuando se pregunta con otras palabras ("¿puedo desayunar antes?").
 * Los puestos en cada lista se suman con Reciprocal Rank Fusion (RRF).
 *
 * Los vectores se comparan en memoria: con decenas de textos es inmediato. Con miles
 * convendría pgvector, cambiando solo este archivo.
 */
export async function recuperar(ctx: Contexto, opciones: OpcionesRecuperacion, consulta: string, maximo = 3): Promise<Documento[]> {
  const docs = ctx.config.conocimiento;
  const porPalabras = buscarConocimiento(docs, consulta, docs.length);
  if (!opciones.embeddings) return porPalabras.slice(0, maximo);

  let porSignificado: Documento[];
  try {
    porSignificado = (await ordenarPorSignificado(ctx, opciones.embeddings, consulta, { ...LIMITES_IA, ...opciones.limites }))
      .filter((x) => x.parecido >= (opciones.umbral ?? UMBRAL))
      .map((x) => x.documento);
  } catch (e) {
    // Si el servicio de embeddings falla, la búsqueda por palabras alcanza para seguir.
    if (!(e instanceof IANoDisponible)) throw e;
    return porPalabras.slice(0, maximo);
  }
  const puntos = new Map<Documento, number>();
  for (const lista of [porPalabras, porSignificado]) {
    lista.forEach((d, i) => puntos.set(d, (puntos.get(d) ?? 0) + 1 / (K + i + 1)));
  }
  return [...puntos].sort((a, b) => b[1] - a[1]).slice(0, maximo).map(([d]) => d);
}
