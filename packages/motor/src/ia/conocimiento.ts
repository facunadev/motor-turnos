import type { Documento } from '../tipos.ts';

const VACIAS = new Set(('a al algo ante con como cual cuando de del desde donde el ella en es esta este esto hay la las lo los me mi mis '
  + 'necesito no o para pero por puedo que quiero se ser si sin sobre su sus te tengo tiene tu un una y ya').split(' '));

export function normalizar(texto: string): string {
  return texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

/** Palabras con peso, recortadas para que "cancelar" y "cancelación" coincidan. */
function raices(texto: string): string[] {
  return (normalizar(texto).match(/[a-z0-9]+/g) ?? []).filter((p) => p.length > 1 && !VACIAS.has(p)).map((p) => p.slice(0, 5));
}

/**
 * La "R" de RAG: encuentra los textos propios que responden una consulta.
 * Puntúa más las palabras raras (idf). Con pocas decenas de textos cortos no
 * hacen falta embeddings ni una base vectorial.
 */
export function buscarConocimiento(documentos: Documento[], consulta: string, maximo = 3): Documento[] {
  const indice = documentos.map((d) => ({ d, titulo: new Set(raices(d.titulo)), texto: new Set(raices(d.texto)) }));
  const buscadas = [...new Set(raices(consulta))];
  return indice
    .map(({ d, titulo, texto }) => {
      let puntos = 0;
      for (const p of buscadas) {
        const frecuencia = indice.filter((x) => x.titulo.has(p) || x.texto.has(p)).length;
        if (frecuencia === 0) continue;
        const rareza = Math.log(1 + documentos.length / frecuencia);
        if (titulo.has(p)) puntos += 2 * rareza;
        else if (texto.has(p)) puntos += rareza;
      }
      return { d, puntos };
    })
    .filter((x) => x.puntos > 0)
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, maximo)
    .map((x) => x.d);
}
