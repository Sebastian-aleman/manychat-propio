/**
 * Cliente del flujo de n8n que genera las respuestas del chatbot.
 * Envía (POST JSON) y espera {respuesta: string, pausar_bot?: boolean}. Timeout 25 s.
 */

export interface MensajeHistorial {
  direccion: "entrante" | "saliente";
  origen: "usuario" | "bot" | "manual";
  texto: string | null;
  fecha: string;
}

export interface PeticionN8n {
  cuenta_id: number;
  ig_user_id: string;
  remitente_id: string;
  texto: string;
  mid: string;
  fecha: string;
  historial: MensajeHistorial[];
}

export interface RespuestaN8n {
  respuesta: string;
  pausar_bot?: boolean;
}

export class ErrorN8n extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErrorN8n";
  }
}

export interface ClienteN8n {
  pedirRespuesta(url: string, peticion: PeticionN8n): Promise<RespuestaN8n>;
}

export const TIMEOUT_N8N_MS = 25_000;

export function crearClienteN8n(opciones: { fetch?: typeof fetch; timeoutMs?: number } = {}): ClienteN8n {
  const hacerFetch = opciones.fetch ?? fetch;
  const timeoutMs = opciones.timeoutMs ?? TIMEOUT_N8N_MS;

  return {
    async pedirRespuesta(url, peticion) {
      let res: Response;
      let texto: string;
      try {
        // El timeout cubre también la lectura del cuerpo.
        const senal = AbortSignal.timeout(timeoutMs);
        res = await hacerFetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(peticion),
          signal: senal,
        });
        texto = await res.text();
      } catch (error) {
        const nombre = error instanceof Error ? error.name : "";
        if (nombre === "TimeoutError" || nombre === "AbortError") {
          throw new ErrorN8n(`n8n no respondió en ${Math.round(timeoutMs / 1000)} s`);
        }
        throw new ErrorN8n(`No se pudo conectar con n8n: ${error instanceof Error ? error.message : String(error)}`);
      }

      if (!res.ok) throw new ErrorN8n(`n8n respondió HTTP ${res.status}: ${texto.slice(0, 200)}`);

      let cuerpo: unknown;
      try {
        cuerpo = JSON.parse(texto);
      } catch {
        throw new ErrorN8n(`n8n no devolvió JSON: ${texto.slice(0, 200)}`);
      }
      // "Respond to Webhook" con "All Incoming Items" devuelve un arreglo: se toma el primero.
      if (Array.isArray(cuerpo)) cuerpo = cuerpo[0];

      const r = cuerpo as Partial<RespuestaN8n> | null;
      if (!r || typeof r.respuesta !== "string") {
        throw new ErrorN8n('La respuesta de n8n no tiene el campo "respuesta" (string)');
      }
      if (r.pausar_bot !== undefined && typeof r.pausar_bot !== "boolean") {
        throw new ErrorN8n('"pausar_bot" debe ser boolean');
      }
      return { respuesta: r.respuesta, pausar_bot: r.pausar_bot === true };
    },
  };
}
