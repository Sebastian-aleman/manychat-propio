import { ErrorApiInstagram, type ClienteInstagram, type Media } from "./tipos";

export interface OpcionesCliente {
  /** p. ej. "https://graph.facebook.com" (variable IG_API_BASE_URL) */
  apiBaseUrl: string;
  /** p. ej. "v24.0" (variable IG_API_VERSION) */
  apiVersion: string;
  /** Devuelve el access token de la cuenta (descifrado de cuentas.token_cifrado). */
  obtenerToken: () => Promise<string>;
  /** Inyectable para tests. Por defecto, fetch global. */
  fetch?: typeof fetch;
  /** Timeout por petición en ms. */
  timeoutMs?: number;
}

/** Campos que pide la lista de reels del panel. */
export const CAMPOS_MEDIA = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp";

interface ErrorGraph {
  error?: { message?: string; code?: number; error_subcode?: number; fbtrace_id?: string };
}

/**
 * Único módulo que habla con la API de Instagram (Graph API, Instagram API with Unified Login).
 * Todo lo demás depende de la interfaz ClienteInstagram, así que se mockea fácil.
 */
export function crearClienteInstagram(opciones: OpcionesCliente): ClienteInstagram {
  const hacerFetch = opciones.fetch ?? fetch;
  const timeoutMs = opciones.timeoutMs ?? 10_000;
  const base = opciones.apiBaseUrl.replace(/\/+$/, "");
  const urlVersionada = (ruta: string) => `${base}/${opciones.apiVersion}/${ruta.replace(/^\/+/, "")}`;

  async function pedir<T>(url: string, init: RequestInit): Promise<T> {
    let respuesta: Response;
    try {
      respuesta = await hacerFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      const motivo = error instanceof Error ? error.message : String(error);
      throw new ErrorApiInstagram(`Error de red con la API de Instagram: ${motivo}`, 0);
    }

    const texto = await respuesta.text();
    let cuerpo: unknown = null;
    try {
      cuerpo = texto ? JSON.parse(texto) : null;
    } catch {
      cuerpo = null;
    }

    if (!respuesta.ok) {
      const e = (cuerpo as ErrorGraph | null)?.error;
      throw new ErrorApiInstagram(
        e?.message ?? `HTTP ${respuesta.status}: ${texto.slice(0, 200)}`,
        respuesta.status,
        e?.code,
        e?.error_subcode,
        e?.fbtrace_id,
      );
    }
    return cuerpo as T;
  }

  async function postJson<T>(ruta: string, cuerpo: unknown): Promise<T> {
    const token = await opciones.obtenerToken();
    return pedir<T>(urlVersionada(ruta), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(cuerpo),
    });
  }

  return {
    async enviarPrivateReply({ igUserId, commentId, texto }) {
      const r = await postJson<{ recipient_id?: string; message_id?: string }>(
        `${encodeURIComponent(igUserId)}/messages`,
        { recipient: { comment_id: commentId }, message: { text: texto } },
      );
      return { messageId: r?.message_id ?? null, recipientId: r?.recipient_id ?? null };
    },

    async enviarMensaje({ igUserId, recipientId, texto }) {
      const r = await postJson<{ recipient_id?: string; message_id?: string }>(
        `${encodeURIComponent(igUserId)}/messages`,
        { recipient: { id: recipientId }, message: { text: texto } },
      );
      return { messageId: r?.message_id ?? null, recipientId: r?.recipient_id ?? null };
    },

    async responderComentario({ commentId, texto }) {
      const r = await postJson<{ id?: string }>(`${encodeURIComponent(commentId)}/replies`, { message: texto });
      return { id: r?.id ?? null };
    },

    async listarMedia({ igUserId, limite = 50 }) {
      const url = new URL(urlVersionada(`${encodeURIComponent(igUserId)}/media`));
      url.searchParams.set("fields", CAMPOS_MEDIA);
      url.searchParams.set("limit", String(limite));
      const token = await opciones.obtenerToken();
      const r = await pedir<{ data?: Array<Record<string, string | undefined>> }>(url.toString(), {
        method: "GET",
        headers: { authorization: `Bearer ${token}` },
      });
      return (r?.data ?? []).map(
        (m): Media => ({
          id: String(m.id),
          caption: m.caption ?? null,
          media_type: m.media_type ?? null,
          media_url: m.media_url ?? null,
          thumbnail_url: m.thumbnail_url ?? null,
          miniatura: m.thumbnail_url ?? (m.media_type === "IMAGE" || m.media_type === "CAROUSEL_ALBUM" ? m.media_url ?? null : null),
          permalink: m.permalink ?? null,
          timestamp: m.timestamp ?? null,
        }),
      );
    },
  };
}

/** Etiqueta para el panel. Sin media_product_type no se distingue un reel de un video: ambos son VIDEO. */
export function tipoMedia(mediaType: string | null): string {
  if (mediaType === "VIDEO") return "Reel / video";
  if (mediaType === "CAROUSEL_ALBUM") return "Carrusel";
  if (mediaType === "IMAGE") return "Imagen";
  return "Publicación";
}
