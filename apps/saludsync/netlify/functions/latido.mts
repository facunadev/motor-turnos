import type { Config } from '@netlify/functions';
import { preparar } from '../../servidor/arranque.ts';
import { ctx } from '../../servidor/produccion.ts';

/**
 * Una vez por día extiende la agenda, borra fotos viejas y usa la base.
 * Supabase pausa los proyectos gratuitos tras una semana sin actividad.
 */
export default async () => {
  await preparar(ctx);
  await ctx.db.consultar('select 1');
};

export const config: Config = { schedule: '0 9 * * *' };
