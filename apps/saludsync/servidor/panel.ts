import { aCupo, COLUMNAS_CUPO, UNIR_RECURSO, nombreServicio, type Contexto, type FilaCupo } from '@turnos/motor';

export async function panelAgenda({ config, db, ahora }: Contexto) {
  const filas = await db.consultar<FilaCupo & { reserva_id: number; persona: string; origen: string; estado: 'confirmada' | 'suspendida' }>(
    `select r.id as reserva_id, r.origen, r.estado, p.nombre as persona, ${COLUMNAS_CUPO}
     from turnos.reservas r
     join turnos.cupos c on c.id = r.cupo_id ${UNIR_RECURSO}
     join turnos.personas p on p.id = r.persona_id
     where r.negocio_id = $1 and r.estado <> 'cancelada' and c.fin > $2
     order by c.inicio limit 200`,
    [config.id, ahora()],
  );
  return filas.map((f) => ({ ...aCupo(config, f), reservaId: f.reserva_id, persona: f.persona, origen: f.origen, estado: f.estado }));
}

export async function panelEspera({ config, db }: Contexto) {
  const filas = await db.consultar(
    `select e.id, e.servicio_id, e.franja, e.creada, p.nombre from turnos.espera e
     join turnos.personas p on p.id = e.persona_id
     where e.negocio_id = $1 and e.estado = 'activa' and p.activa order by e.creada, e.id limit 200`,
    [config.id],
  );
  return filas.map((f) => ({ id: f.id, persona: f.nombre, servicio: nombreServicio(config, f.servicio_id), franja: f.franja, creada: new Date(f.creada).toISOString() }));
}

/** Métricas reales de uso del modelo. No incluye lo que escribieron las personas. */
export async function panelIA({ config, db, ahora }: Contexto) {
  const [r] = await db.consultar(
    `select count(*)::int as llamadas,
            (count(*) filter (where estado = 'error'))::int as errores,
            coalesce(sum(tokens_entrada), 0)::int as tokens_entrada,
            coalesce(sum(tokens_salida), 0)::int as tokens_salida,
            (percentile_cont(0.5) within group (order by latencia_ms))::int as p50,
            (percentile_cont(0.95) within group (order by latencia_ms))::int as p95
     from turnos.ia_registros where negocio_id = $1 and creado > $2::timestamptz - interval '7 days'`,
    [config.id, ahora()],
  );
  const ultimas = await db.consultar(
    `select id, operacion, modelo, estado, latencia_ms, tokens_entrada, tokens_salida, detalle, creado
     from turnos.ia_registros where negocio_id = $1 order by id desc limit 30`,
    [config.id],
  );
  return { resumen: r!, ultimas: ultimas.map((u) => ({ ...u, creado: new Date(u.creado).toISOString() })) };
}
