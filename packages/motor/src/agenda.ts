import { aCupo, COLUMNAS_CUPO, UNIR_RECURSO, type Contexto, type FilaCupo } from './contexto.ts';
import { ErrorTurnos } from './errores.ts';
import { aInstante, diaSemana, fechaLocal, sumarDias, sumarMinutos } from './fechas.ts';
import type { Cupo, Franja, Recurso } from './tipos.ts';

export interface FiltroCupos {
  servicioId: string;
  /** Fechas locales "AAAA-MM-DD", ambas inclusive. */
  desde?: string;
  hasta?: string;
  franja?: Franja;
  limite?: number;
}

/**
 * Crea los cupos de los próximos días según la agenda de cada recurso.
 * Se puede llamar muchas veces: los que ya existen no se tocan.
 */
export async function generarAgenda({ config, db, ahora }: Contexto): Promise<void> {
  await db.consultar(
    `insert into turnos.recursos (negocio_id, id, nombre, servicio_id, lugar, agenda)
     select $1, r.id, r.nombre, r."servicioId", r.lugar, r.agenda
     from jsonb_to_recordset($2::jsonb) as r(id text, nombre text, "servicioId" text, lugar text, agenda jsonb)
     on conflict do nothing`,
    [config.id, JSON.stringify(config.recursos)],
  );
  const recursos = await db.consultar<Pick<Recurso, 'id' | 'agenda'> & { servicio_id: string }>(
    'select id, servicio_id, agenda from turnos.recursos where negocio_id = $1 and activo', [config.id],
  );
  const hoy = fechaLocal(ahora(), config.zonaHoraria);
  const filas: { servicio: string; recurso: string; inicio: string; fin: string }[] = [];

  for (const recurso of recursos) {
    const servicio = config.servicios.find((s) => s.id === recurso.servicio_id);
    if (!servicio) throw new Error(`El recurso ${recurso.id} apunta a un servicio inexistente`);
    for (let i = 0; i <= config.reglas.diasVisibles; i++) {
      const fecha = sumarDias(hoy, i);
      for (const bloque of recurso.agenda) {
        if (!bloque.dias.includes(diaSemana(fecha))) continue;
        const cierre = aInstante(fecha, bloque.hasta, config.zonaHoraria);
        let inicio = aInstante(fecha, bloque.desde, config.zonaHoraria);
        for (;;) {
          const fin = sumarMinutos(inicio, servicio.duracionMin);
          if (fin > cierre) break;
          filas.push({ servicio: servicio.id, recurso: recurso.id, inicio: inicio.toISOString(), fin: fin.toISOString() });
          inicio = fin;
        }
      }
    }
  }

  await db.consultar(
    `insert into turnos.cupos (negocio_id, servicio_id, recurso_id, inicio, fin)
     select $1, f.servicio, f.recurso, f.inicio, f.fin
     from jsonb_to_recordset($2::jsonb) as f(servicio text, recurso text, inicio timestamptz, fin timestamptz)
     on conflict do nothing`,
    [config.id, JSON.stringify(filas)],
  );
}

export async function buscarCupos({ config, db, ahora }: Contexto, filtro: FiltroCupos): Promise<Cupo[]> {
  if (!config.servicios.some((s) => s.id === filtro.servicioId)) {
    throw new ErrorTurnos('servicio_inexistente', 'No encontramos ese servicio.', 404);
  }
  const t = ahora();
  const filas = await db.consultar<FilaCupo>(
    `select ${COLUMNAS_CUPO} from turnos.cupos c ${UNIR_RECURSO}
     where rec.activo and c.negocio_id = $1 and c.servicio_id = $2
       and c.inicio > $3
       and (c.ofrecido_hasta is null or c.ofrecido_hasta <= $4)
       and not exists (select 1 from turnos.reservas r where r.cupo_id = c.id and r.estado <> 'cancelada')
       and ($5::date is null or (c.inicio at time zone $8)::date >= $5::date)
       and ($6::date is null or (c.inicio at time zone $8)::date <= $6::date)
       and ($7 = 'cualquiera' or ($7 = 'manana') = (extract(hour from c.inicio at time zone $8) < 13))
     order by c.inicio, c.id
     limit $9`,
    [
      config.id, filtro.servicioId, sumarMinutos(t, config.reglas.anticipacionMinimaMin), t,
      filtro.desde ?? null, filtro.hasta ?? null, filtro.franja ?? 'cualquiera', config.zonaHoraria, filtro.limite ?? 200,
    ],
  );
  return filas.map((f) => aCupo(config, f));
}
