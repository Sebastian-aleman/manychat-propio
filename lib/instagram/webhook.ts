/**
 * Tipos y parseo del payload de webhooks de Instagram (campo "comments").
 *
 * Ejemplo:
 * {
 *   "object": "instagram",
 *   "entry": [{
 *     "id": "<IG_ID de la cuenta>",
 *     "time": 1765440000,
 *     "changes": [{
 *       "field": "comments",
 *       "value": {
 *         "id": "<comment_id>",
 *         "text": "Quiero la GUÍA",
 *         "from": { "id": "<IGSID autor>", "username": "ana" },
 *         "media": { "id": "<media_id>", "media_product_type": "REELS" }
 *       }
 *     }]
 *   }]
 * }
 */

export interface ValorComentario {
  id?: string;
  text?: string;
  parent_id?: string;
  from?: { id?: string; username?: string };
  media?: { id?: string; media_product_type?: string };
}

export interface PayloadWebhook {
  object?: string;
  entry?: Array<{
    id?: string;
    time?: number;
    changes?: Array<{ field?: string; value?: unknown }>;
  }>;
}

export interface EventoComentario {
  commentId: string;
  texto: string;
  mediaId: string | null;
  mediaProductType: string | null;
  autorId: string | null;
  username: string | null;
  parentId: string | null;
  /** ID de la cuenta que recibió el webhook (entry.id). */
  cuentaId: string | null;
  /** Momento del evento según Meta (entry.time). null si no vino. */
  fecha: Date | null;
}

/** entry.time puede venir en segundos o en milisegundos según el producto. */
function aFecha(time: number | undefined): Date | null {
  if (typeof time !== "number" || !Number.isFinite(time) || time <= 0) return null;
  return new Date(time < 1e12 ? time * 1000 : time);
}

/** Extrae los eventos de comentario válidos del payload. Ignora el resto. */
export function extraerComentarios(payload: PayloadWebhook): EventoComentario[] {
  if (!payload || payload.object !== "instagram" || !Array.isArray(payload.entry)) return [];

  const eventos: EventoComentario[] = [];
  for (const entry of payload.entry) {
    for (const cambio of entry?.changes ?? []) {
      if (cambio?.field !== "comments") continue;
      const v = (cambio.value ?? {}) as ValorComentario;
      if (!v.id || typeof v.text !== "string") continue;
      eventos.push({
        commentId: String(v.id),
        texto: v.text,
        mediaId: v.media?.id ?? null,
        mediaProductType: v.media?.media_product_type ?? null,
        autorId: v.from?.id ?? null,
        username: v.from?.username ?? null,
        parentId: v.parent_id ?? null,
        cuentaId: entry.id ?? null,
        fecha: aFecha(entry.time),
      });
    }
  }
  return eventos;
}
