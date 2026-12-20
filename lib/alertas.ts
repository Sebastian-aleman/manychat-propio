/**
 * Alertas operativas. Canales (todos opcionales, se usan los que estén configurados):
 *  - ALERTA_WEBHOOK_URL: POST {tipo, cuenta, mensaje, fecha} (p. ej. un webhook de n8n → Telegram).
 *  - TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID: mensaje directo por la API de bots de Telegram.
 *  - RESEND_API_KEY + ALERTA_EMAIL_PARA (+ ALERTA_EMAIL_DE): correo por Resend.
 * Sin ninguno, solo deja el log. Nunca lanza: una alerta que falla no rompe el flujo que la disparó.
 */

export type TipoAlerta =
  | "token_por_vencer"
  | "comentarios_pendientes"
  | "envio_fallido"
  | "token_invalido"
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
  telegram?: { token: string; chatId: string };
  email?: { apiKey: string; para: string; de: string };
  fetch?: typeof fetch;
  ahora?: () => Date;
  timeoutMs?: number;
}

export function crearAlertador(opciones: OpcionesAlertador = {}): Alertador {
  const hacerFetch = opciones.fetch ?? fetch;
  const ahora = opciones.ahora ?? (() => new Date());
  const timeoutMs = opciones.timeoutMs ?? 10_000;

  const enviar = async (canal: string, url: string, init: RequestInit) => {
    try {
      const res = await hacerFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) console.error(`[alerta] ${canal} respondió HTTP ${res.status}`);
    } catch (error) {
      console.error(`[alerta] no se pudo enviar por ${canal}`, error instanceof Error ? error.message : error);
    }
  };

  return async (alerta) => {
    const cuerpo: CuerpoAlerta = { ...alerta, fecha: ahora().toISOString() };
    const titulo = `${TITULOS[cuerpo.tipo] ?? cuerpo.tipo}${cuerpo.cuenta ? ` · ${cuerpo.cuenta}` : ""}`;
    console.warn(`[alerta] ${cuerpo.tipo}${cuerpo.cuenta ? ` (${cuerpo.cuenta})` : ""}: ${cuerpo.mensaje}`);
    const envios: Promise<void>[] = [];

    if (opciones.url) {
      envios.push(
        enviar("ALERTA_WEBHOOK_URL", opciones.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(cuerpo),
        }),
      );
    }
    if (opciones.telegram) {
      envios.push(
        enviar("Telegram", `https://api.telegram.org/bot${opciones.telegram.token}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: opciones.telegram.chatId, text: `⚠️ ${titulo}\n${cuerpo.mensaje}`, disable_web_page_preview: true }),
        }),
      );
    }
    if (opciones.email) {
      envios.push(
        enviar("Resend", "https://api.resend.com/emails", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${opciones.email.apiKey}` },
          body: JSON.stringify({
            from: opciones.email.de,
            to: opciones.email.para.split(",").map((x) => x.trim()).filter(Boolean),
            subject: `[ManyChat propio] ${titulo}`,
            text: `${cuerpo.mensaje}\n\n${cuerpo.fecha}`,
          }),
        }),
      );
    }
    await Promise.all(envios);
  };
}

const TITULOS: Record<TipoAlerta, string> = {
  token_por_vencer: "Token por vencer",
  comentarios_pendientes: "Comentarios atorados",
  envio_fallido: "Envío fallido",
  token_invalido: "Token inválido",
  n8n_fallo: "Falla de n8n",
};

/** Alertador que no hace nada (por defecto en el motor si no se inyecta uno). */
export const sinAlertas: Alertador = async () => {};
