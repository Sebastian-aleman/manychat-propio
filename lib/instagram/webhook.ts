/**
 * Tipos y parseo del payload de webhooks de Instagram (Instagram API with Unified Login):
 * objeto "instagram", entry[].id = ig_user_id de la cuenta que recibe el evento,
 * campo "comments" en entry[].changes[] y campo "messages" en entry[].messaging[].
 * Suposiciones sobre la forma del payload: DECISIONES.md, punto 68.
 *
 * Ejemplo de "comments":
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

/**
 * Ejemplo de "messages":
 * { "object": "instagram", "entry": [{ "id": "<IG_ID>", "time": 1765440000,
 *   "messaging": [{ "sender": {"id": "<IGSID>"}, "recipient": {"id": "<IG_ID>"},
 *                   "timestamp": 1765440000123,
 *                   "message": { "mid": "aWdf...", "text": "hola", "is_echo": false } }] }] }
 * En los ecos (mensajes que salieron de la cuenta) sender y recipient van invertidos e is_echo = true.
 * Por si Meta lo manda con la forma de "changes" (p. ej. el botón "Probar" del panel de webhooks),
 * también se acepta entry[].changes[] con field "messages" y value = un item de messaging.
 */
export interface ItemMensajeria {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    is_deleted?: boolean;
    is_unsupported?: boolean;
    attachments?: Array<{ type?: string; payload?: { url?: string } }>;
    /** Respuesta rápida (quick reply) que tocó la persona. */
    quick_reply?: { payload?: string };
    /** Respuesta a una historia de la cuenta. */
    reply_to?: { mid?: string; story?: { id?: string; url?: string } };
  };
  /** Botón postback que tocó la persona (campo messaging_postbacks). */
  postback?: { mid?: string; title?: string; payload?: string };
}

export interface PayloadWebhook {
  object?: string;
  entry?: Array<{
    id?: string;
    time?: number;
    changes?: Array<{ field?: string; value?: unknown }>;
    messaging?: Array<ItemMensajeria>;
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

export interface EventoMensaje {
  /** entry.id: la cuenta que recibió el evento. */
  cuentaId: string | null;
  remitenteId: string | null;
  destinatarioId: string | null;
  mid: string;
  texto: string | null;
  esEco: boolean;
  tieneAdjuntos: boolean;
  fecha: Date | null;
  /** Payload de un botón (postback) o de una respuesta rápida. null si es un mensaje normal. */
  payload: string | null;
  /** respuesta = respondió a una historia; mencion = te mencionó en su historia. */
  historia: "respuesta" | "mencion" | null;
}

/** Extrae los mensajes (incluidos ecos) de entry.messaging. Ignora lecturas, reacciones, borrados, etc. */
export function extraerMensajes(payload: PayloadWebhook): EventoMensaje[] {
  if (!payload || payload.object !== "instagram" || !Array.isArray(payload.entry)) return [];

  const eventos: EventoMensaje[] = [];
  for (const entry of payload.entry) {
    const items: ItemMensajeria[] = [
      ...(entry?.messaging ?? []),
      ...(entry?.changes ?? [])
        .filter((c) => c?.field === "messages" || c?.field === "messaging_postbacks")
        .map((c) => (c.value ?? {}) as ItemMensajeria),
    ];
    for (const item of items) {
      const fecha = aFecha(item?.timestamp) ?? aFecha(entry.time);
      const base = { cuentaId: entry.id ?? null, remitenteId: item?.sender?.id ?? null, destinatarioId: item?.recipient?.id ?? null };
      // Botón tocado (messaging_postbacks): no trae message.
      if (item?.postback?.payload) {
        eventos.push({
          ...base,
          mid: String(item.postback.mid ?? `postback:${base.remitenteId}:${item.timestamp ?? entry.time ?? ""}:${item.postback.payload}`),
          texto: item.postback.title ?? null,
          esEco: false,
          tieneAdjuntos: false,
          fecha,
          payload: item.postback.payload,
          historia: null,
        });
        continue;
      }
      const m = item?.message;
      if (!m?.mid || m.is_deleted || m.is_unsupported) continue;
      const adjuntos = Array.isArray(m.attachments) ? m.attachments : [];
      const mencion = adjuntos.some((a) => a?.type === "story_mention");
      eventos.push({
        ...base,
        mid: String(m.mid),
        texto: typeof m.text === "string" && m.text.trim() !== "" ? m.text : null,
        esEco: m.is_echo === true,
        tieneAdjuntos: adjuntos.length > 0,
        fecha,
        payload: m.quick_reply?.payload ?? null,
        historia: mencion ? "mencion" : m.reply_to?.story ? "respuesta" : null,
      });
    }
  }
  return eventos;
}
