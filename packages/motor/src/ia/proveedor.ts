export interface MensajeIA {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: LlamadaIA[];
  tool_call_id?: string;
}

export interface LlamadaIA {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface HerramientaIA {
  type: 'function';
  function: { name: string; description: string; parameters: object };
}

export interface RespuestaIA {
  mensaje: MensajeIA;
  tokensEntrada: number;
  tokensSalida: number;
}

export interface ProveedorIA {
  modelo: string;
  completar(mensajes: MensajeIA[], herramientas: HerramientaIA[], senal: AbortSignal): Promise<RespuestaIA>;
}

/**
 * Habla el formato "chat completions", que entienden Gemini, OpenAI, Groq y
 * también Ollama. Pasar de la nube a un modelo local es cambiar tres variables.
 */
export function crearProveedor(opciones: { url: string; modelo: string; clave?: string }): ProveedorIA {
  const destino = `${opciones.url.replace(/\/+$/, '')}/chat/completions`;
  return {
    modelo: opciones.modelo,
    async completar(mensajes, herramientas, senal) {
      const r = await fetch(destino, {
        method: 'POST',
        signal: senal,
        headers: {
          'content-type': 'application/json',
          ...(opciones.clave ? { authorization: `Bearer ${opciones.clave}` } : {}),
        },
        body: JSON.stringify({
          model: opciones.modelo,
          messages: mensajes,
          ...(herramientas.length > 0 ? { tools: herramientas } : {}),
        }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
      const datos: any = await r.json();
      const mensaje = datos.choices?.[0]?.message;
      if (!mensaje) throw new Error('La respuesta del modelo llegó vacía');
      return {
        // Se devuelve tal cual: Gemini agrega campos propios que hay que reenviarle.
        mensaje,
        tokensEntrada: datos.usage?.prompt_tokens ?? 0,
        tokensSalida: datos.usage?.completion_tokens ?? 0,
      };
    },
  };
}
