export interface MensajeIA {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | ParteIA[] | null;
  tool_calls?: LlamadaIA[];
  tool_call_id?: string;
}

export type ParteIA = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

export interface PedidoIA {
  mensajes: MensajeIA[];
  herramientas?: HerramientaIA[];
  /** JSON Schema que tiene que cumplir la respuesta. */
  esquema?: object;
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
  completar(pedido: PedidoIA, senal: AbortSignal): Promise<RespuestaIA>;
}

/**
 * Habla el formato "chat completions", que entienden Gemini, OpenAI, Groq y
 * también Ollama. Pasar de la nube a un modelo local es cambiar tres variables.
 */
export function crearProveedor(opciones: { url: string; modelo: string; clave?: string }): ProveedorIA {
  const destino = `${opciones.url.replace(/\/+$/, '')}/chat/completions`;
  return {
    modelo: opciones.modelo,
    async completar({ mensajes, herramientas, esquema }, senal) {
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
          ...(herramientas?.length ? { tools: herramientas } : {}),
          ...(esquema ? { response_format: { type: 'json_schema', json_schema: { name: 'respuesta', schema: esquema, strict: true } } } : {}),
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

export interface ProveedorEmbeddings {
  modelo: string;
  vectorizar(textos: string[], senal: AbortSignal): Promise<{ vectores: number[][]; tokens: number }>;
}

/** Convierte textos en listas de números: dos textos de significado parecido dan listas parecidas. */
export function crearProveedorEmbeddings(opciones: { url: string; modelo: string; clave?: string }): ProveedorEmbeddings {
  const destino = `${opciones.url.replace(/\/+$/, '')}/embeddings`;
  return {
    modelo: opciones.modelo,
    async vectorizar(textos, senal) {
      const r = await fetch(destino, {
        method: 'POST',
        signal: senal,
        headers: { 'content-type': 'application/json', ...(opciones.clave ? { authorization: `Bearer ${opciones.clave}` } : {}) },
        body: JSON.stringify({ model: opciones.modelo, input: textos }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`);
      const datos: any = await r.json();
      const vectores: number[][] = (datos.data ?? []).map((d: any) => d.embedding);
      // Algunos modelos juntan todos los textos en un solo vector: eso no sirve para buscar.
      if (vectores.length !== textos.length || vectores.some((v) => !Array.isArray(v) || v.length === 0)) {
        throw new Error(`Se pidieron ${textos.length} vectores y llegaron ${vectores.length}`);
      }
      return { vectores, tokens: datos.usage?.prompt_tokens ?? 0 };
    },
  };
}
