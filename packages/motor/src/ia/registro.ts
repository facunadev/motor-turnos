import type { Contexto } from '../contexto.ts';
import type { HerramientaIA, MensajeIA, ProveedorIA, RespuestaIA } from './proveedor.ts';

export interface LimitesIA {
  /** Tiempo máximo de cada llamada. */
  esperaMs: number;
  /** Tope de tokens en 24 horas. Al llegar, se sigue sin IA. */
  tokensPorDia: number;
  /** Con esta cantidad de errores en un minuto se deja de llamar por un rato. */
  erroresPorMinuto: number;
}

export const LIMITES_IA: LimitesIA = { esperaMs: 20_000, tokensPorDia: 500_000, erroresPorMinuto: 3 };

export class IANoDisponible extends Error {}

/** Única puerta de salida hacia el modelo: controla el gasto, corta si falla y mide todo. */
export async function llamarIA(
  ctx: Contexto, proveedor: ProveedorIA, limites: LimitesIA, operacion: string,
  mensajes: MensajeIA[], herramientas: HerramientaIA[] = [],
): Promise<RespuestaIA> {
  const [uso] = await ctx.db.consultar<{ tokens: number; errores: number }>(
    `select coalesce(sum(tokens_entrada + tokens_salida), 0)::int as tokens,
            (count(*) filter (where estado = 'error' and creado > $2::timestamptz - interval '1 minute'))::int as errores
     from turnos.ia_registros where negocio_id = $1 and creado > $2::timestamptz - interval '24 hours'`,
    [ctx.config.id, ctx.ahora()],
  );
  if (uso!.tokens >= limites.tokensPorDia) throw new IANoDisponible('Se alcanzó el tope diario de tokens');
  if (uso!.errores >= limites.erroresPorMinuto) throw new IANoDisponible('Corte preventivo por errores repetidos');

  const inicio = performance.now();
  try {
    const r = await proveedor.completar(mensajes, herramientas, AbortSignal.timeout(limites.esperaMs));
    await registrar('ok', r.tokensEntrada, r.tokensSalida, r.mensaje.tool_calls?.map((t) => t.function.name).join(', ') || null);
    return r;
  } catch (e) {
    await registrar('error', 0, 0, String(e).slice(0, 300));
    throw new IANoDisponible('El modelo no respondió', { cause: e });
  }

  async function registrar(estado: 'ok' | 'error', entrada: number, salida: number, detalle: string | null) {
    const latencia = Math.round(performance.now() - inicio);
    console.log(JSON.stringify({ tipo: 'ia', operacion, modelo: proveedor.modelo, estado, latencia_ms: latencia, tokens_entrada: entrada, tokens_salida: salida, detalle }));
    await ctx.db.consultar(
      `insert into turnos.ia_registros (negocio_id, operacion, modelo, estado, latencia_ms, tokens_entrada, tokens_salida, detalle, creado)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [ctx.config.id, operacion, proveedor.modelo, estado, latencia, entrada, salida, detalle, ctx.ahora()],
    );
  }
}
