/**
 * Alertas operativas. Hace POST a ALERTA_WEBHOOK_URL (p. ej. un webhook de n8n que te avise)
 * con {tipo, cuenta, mensaje, fecha}. Si no está configurada, solo deja el log.
 * Nunca lanza: una alerta que falla no debe romper el flujo que la disparó.
 */

export type TipoAlerta =
  | "token_renovacion_fallida"
  | "token_por_vencer"
  | "comentarios_pendientes"
  | "envio_fallido"
  | "n8n_fallo";

export interface Alerta {
  tipo: TipoAlerta;
  /** Nombre de la cuenta afectada, o null si la alerta es general. */
  cuenta: string | null;
  mensaje: string;
}

export interface CuerpoAlerta extends Alerta {
  /** ISO 8601 */
  fecha: string;
}

export type Alertador = (alerta: Alerta) => Promise<void>;

export interface OpcionesAlertador {
  url?: string;
  fetch?: typeof fetch;
  ahora?: () => Date;
  timeoutMs?: number;
}

export function crearAlertador(opciones: OpcionesAlertador = {}): Alertador {
  const hacerFetch = opciones.fetch ?? fetch;
  const ahora = opciones.ahora ?? (() => new Date());
  const timeoutMs = opciones.timeoutMs ?? 10_000;

  return async (alerta) => {
    const cuerpo: CuerpoAlerta = { ...alerta, fecha: ahora().toISOString() };
    console.warn(`[alerta] ${cuerpo.tipo}${cuerpo.cuenta ? ` (${cuerpo.cuenta})` : ""}: ${cuerpo.mensaje}`);
    if (!opciones.url) return;

    try {
      const res = await hacerFetch(opciones.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) console.error(`[alerta] ALERTA_WEBHOOK_URL respondió HTTP ${res.status}`);
    } catch (error) {
      console.error("[alerta] no se pudo enviar la alerta", error instanceof Error ? error.message : error);
    }
  };
}

/** Alertador que no hace nada (por defecto en el motor si no se inyecta uno). */
export const sinAlertas: Alertador = async () => {};
