import type { Canal } from './mensajeria.ts';

export interface OpcionesEmail {
  clave: string;
  /** Remitente, por ejemplo "SaludSync <onboarding@resend.dev>". */
  de: string;
  /**
   * Única casilla que recibe todos los avisos. En una demo pública no se guardan
   * direcciones de personas, y así nadie puede usar el sitio para escribirle a un tercero.
   */
  para: string;
  asunto: string;
  topeDiario: number;
  url?: string;
  esperaMs?: number;
}

/** Envía por email con la API de Resend. */
export function crearCanalEmail({ clave, de, para, asunto, topeDiario, url = 'https://api.resend.com/emails', esperaMs = 5_000 }: OpcionesEmail): Canal {
  return {
    nombre: 'email',
    topeDiario,
    async enviar({ nombre, texto, enlace }) {
      const r = await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${clave}`, 'content-type': 'application/json', 'user-agent': 'motor-turnos' },
        body: JSON.stringify({ from: de, to: [para], subject: asunto, text: [`Aviso para ${nombre}:`, texto, enlace].filter(Boolean).join('\n\n') }),
        signal: AbortSignal.timeout(esperaMs),
      });
      await r.body?.cancel();
      // Solo el código: el detalle del servicio puede incluir la dirección y esto va al registro.
      if (!r.ok) throw new Error(`El servicio de email respondió ${r.status}`);
    },
  };
}
