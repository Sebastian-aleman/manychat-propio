export interface Media {
  id: string;
  caption: string | null;
  media_type: string | null;
  media_product_type: string | null;
  /** Miniatura: thumbnail_url en videos/reels, media_url en imágenes. */
  miniatura: string | null;
  permalink: string | null;
  timestamp: string | null;
}

/** Contrato del cliente de la API de Instagram. Implementado en ./client.ts; en tests se mockea. */
export interface ClienteInstagram {
  /** Private reply: POST /{igUserId}/messages con recipient.comment_id. */
  enviarPrivateReply(params: {
    igUserId: string;
    commentId: string;
    texto: string;
  }): Promise<{ messageId: string | null; recipientId: string | null }>;

  /** Mensaje normal dentro de la ventana de 24 h: POST /{igUserId}/messages con recipient.id. */
  enviarMensaje(params: {
    igUserId: string;
    recipientId: string;
    texto: string;
  }): Promise<{ messageId: string | null; recipientId: string | null }>;

  /** Respuesta pública: POST /{commentId}/replies. */
  responderComentario(params: { commentId: string; texto: string }): Promise<{ id: string | null }>;

  /** GET /me/media: publicaciones y reels de la cuenta (más recientes primero). */
  listarMedia(limite?: number): Promise<Media[]>;

  /** GET /refresh_access_token?grant_type=ig_refresh_token. */
  refrescarToken(tokenActual: string): Promise<{ accessToken: string; expiraEnSegundos: number | null }>;
}

/** Error de la Graph API con los datos que Meta devuelve en `error`. */
export class ErrorApiInstagram extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly codigo?: number,
    readonly subcodigo?: number,
    readonly fbtraceId?: string,
  ) {
    super(message);
    this.name = "ErrorApiInstagram";
  }
}
