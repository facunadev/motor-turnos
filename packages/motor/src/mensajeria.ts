import type { Consulta } from './db.ts';
import type { Contexto } from './contexto.ts';
import type { Mensaje } from './tipos.ts';

/**
 * Por dónde salen los avisos. Para usar WhatsApp, Telegram o correo real alcanza
 * con escribir otra clase con este método: el resto del motor no cambia.
 */
export interface Canal {
  nombre: string;
  enviar(mensaje: { personaId: number; texto: string; enlace: string | null }): Promise<void>;
}

/** No envía nada afuera: el mensaje solo se ve en la bandeja de la app. */
export const canalSimulado: Canal = {
  nombre: 'simulado',
  enviar: async () => {},
};

/** Guarda el aviso dentro de la misma transacción que el cambio que lo causó. */
export async function encolar(q: Consulta, negocioId: string, personaId: number, texto: string, enlace: string | null = null): Promise<void> {
  await q('insert into turnos.mensajes (negocio_id, persona_id, texto, enlace) values ($1, $2, $3, $4)', [negocioId, personaId, texto, enlace]);
}

/** Envía lo pendiente después de confirmar la transacción. Un envío fallido nunca deshace un turno. */
export async function despachar({ db, canal, config }: Contexto): Promise<void> {
  const pendientes = await db.consultar(
    `update turnos.mensajes set estado = 'enviado' where negocio_id = $1 and estado = 'pendiente'
     returning id, persona_id, texto, enlace`,
    [config.id],
  );
  await Promise.all(pendientes.map(async (m) => {
    try {
      await canal.enviar({ personaId: m.persona_id, texto: m.texto, enlace: m.enlace });
    } catch (e) {
      console.error(JSON.stringify({ tipo: 'mensajeria', canal: canal.nombre, mensaje: m.id, error: String(e) }));
      await db.consultar(`update turnos.mensajes set estado = 'fallido' where id = $1`, [m.id]);
    }
  }));
}

export async function bandeja({ db, config }: Contexto, personaId: number): Promise<Mensaje[]> {
  const filas = await db.consultar(
    `select id, texto, enlace, creado, leido from turnos.mensajes
     where negocio_id = $1 and persona_id = $2 order by id desc limit 50`,
    [config.id, personaId],
  );
  return filas.reverse().map((m) => ({ id: m.id, texto: m.texto, enlace: m.enlace, leido: m.leido, creado: new Date(m.creado).toISOString() }));
}

export async function marcarLeidos({ db, config }: Contexto, personaId: number): Promise<void> {
  await db.consultar('update turnos.mensajes set leido = true where negocio_id = $1 and persona_id = $2 and not leido', [config.id, personaId]);
}
