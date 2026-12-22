import { canalSimulado, crearCanalEmail, crearProveedor, crearProveedorEmbeddings, ESQUEMA, fechaLocal, generarAgenda, type Canal, type Contexto, type Db, type OpcionesAsistente } from '@turnos/motor';
import { saludsync } from '../negocio.ts';
import { sembrarDemo } from './demo.ts';
import { borrarImagenesViejas, ESQUEMA_ORDENES } from './ordenes.ts';

export function crearContexto(db: Db, secreto: string, urlBase: string, extra: Pick<Contexto, 'enSegundoPlano'> & { canal?: Canal } = {}): Contexto {
  return { config: saludsync, db, canal: canalSimulado, secreto, urlBase, ahora: () => new Date(), ...extra };
}

/** El email es opcional: sin EMAIL_CLAVE y EMAIL_PARA, los avisos quedan solo en la app. */
export function canalDesdeEntorno(): Canal {
  const { EMAIL_CLAVE: clave, EMAIL_PARA: para, EMAIL_DE, EMAIL_TOPE_DIARIO } = process.env;
  if (!clave || !para) return canalSimulado;
  return crearCanalEmail({
    clave, para, de: EMAIL_DE || `${saludsync.nombre} <onboarding@resend.dev>`,
    asunto: `Aviso de ${saludsync.nombre}`, topeDiario: Number(EMAIL_TOPE_DIARIO) || 40,
  });
}

/** IA_MODELO_VISION es opcional: sirve cuando el modelo de chat no lee imágenes. */
export function opcionesDesdeEntorno(): { ia: OpcionesAsistente; vision: OpcionesAsistente } {
  const { IA_URL: url, IA_MODELO, IA_MODELO_VISION, IA_MODELO_EMBEDDINGS, IA_UMBRAL, IA_ESPERA_MS, IA_CLAVE: clave } = process.env;
  // Un modelo en la propia computadora puede tardar bastante más que uno en la nube.
  const esLocal = ['localhost', '127.0.0.1'].includes(URL.parse(url ?? '')?.hostname ?? '');
  const limites = { esperaMs: Number(IA_ESPERA_MS) || (esLocal ? 180_000 : 20_000) };
  const crear = (modelo?: string) => (url && modelo ? crearProveedor({ url, modelo, clave }) : null);
  return {
    ia: {
      proveedor: crear(IA_MODELO),
      embeddings: url && IA_MODELO_EMBEDDINGS ? crearProveedorEmbeddings({ url, modelo: IA_MODELO_EMBEDDINGS, clave }) : null,
      umbral: IA_UMBRAL ? Number(IA_UMBRAL) : undefined,
      limites,
    },
    vision: { proveedor: crear(IA_MODELO_VISION || IA_MODELO), limites },
  };
}

/**
 * Rearma el certificado de DATABASE_CA. Al pegarlo en un panel, los saltos de línea
 * pueden quedar como espacios o como "\n" escrito, y TLS no lo aceptaría.
 */
export function leerCertificado(valor: string | undefined): string | undefined {
  if (!valor?.trim()) return undefined;
  const bloques = [...valor.matchAll(/-----BEGIN CERTIFICATE-----(.*?)-----END CERTIFICATE-----/gs)];
  if (bloques.length === 0) throw new Error('DATABASE_CA no tiene un certificado completo, de BEGIN CERTIFICATE a END CERTIFICATE');
  return bloques.map(([, cuerpo]) => {
    const lineas = cuerpo!.replace(/\\[rn]|\s/g, '').match(/.{1,64}/g) ?? [];
    return ['-----BEGIN CERTIFICATE-----', ...lineas, '-----END CERTIFICATE-----', ''].join('\n');
  }).join('');
}

let preparado: { dia: string; tarea: Promise<void> } | null = null;

/** Prepara la base y extiende la agenda una vez por día. Repetirlo no cambia nada. */
export function preparar(ctx: Contexto): Promise<void> {
  const dia = fechaLocal(ctx.ahora(), ctx.config.zonaHoraria);
  if (preparado?.dia !== dia) {
    const tarea = (async () => {
      // Se consulta la tabla más nueva: si falta, el script completa lo que haga falta.
      const [hay] = await ctx.db.consultar(`select to_regclass('turnos.recursos') as tabla`);
      if (!hay!.tabla) await ctx.db.ejecutarScript(ESQUEMA + ESQUEMA_ORDENES);
      await generarAgenda(ctx);
      await sembrarDemo(ctx);
      await borrarImagenesViejas(ctx);
    })();
    preparado = { dia, tarea };
    // Si falla (por ejemplo, la base no responde) el próximo pedido lo intenta de nuevo.
    tarea.catch(() => { preparado = null; });
  }
  return preparado.tarea;
}
