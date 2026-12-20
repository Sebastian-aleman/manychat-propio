export interface Media {
  id: string;
  caption: string | null;
  /** IMAGE, VIDEO (incluye reels) o CAROUSEL_ALBUM. */
  media_type: string | null;
  media_url: string | null;
  thumbnail_url: string | null;
  /** Miniatura: thumbnail_url en videos/reels, media_url en imágenes. */
  miniatura: string | null;
  permalink: string | null;
  timestamp: string | null;
}

/** Botón postback: al tocarlo llega un webhook con `payload`. */
export interface Boton {
  titulo: string;
  payload: string;
}

/** Perfil de quien escribe por DM (API de perfil de usuario de Instagram). */
export interface PerfilUsuario {
  username: string | null;
  nombre: string | null;
  foto: string | null;
  /** is_user_follow_business: ¿sigue a la cuenta? null si Meta no lo devolvió. */
  sigueCuenta: boolean | null;
}

/** Contrato del cliente de la API de Instagram. Implementado en ./client.ts; en tests se mockea. */
export interface ClienteInstagram {
  /** Private reply: POST /{igUserId}/messages con recipient.comment_id. */
  enviarPrivateReply(params: {
    igUserId: string;
    commentId: string;
    texto: string;
    /** Botón de respuesta (plantilla de botón con postback). */
    boton?: Boton;
  }): Promise<{ messageId: string | null; recipientId: string | null }>;

  /** Mensaje normal dentro de la ventana de 24 h: POST /{igUserId}/messages con recipient.id. */
  enviarMensaje(params: {
    igUserId: string;
    recipientId: string;
    texto: string;
    boton?: Boton;
  }): Promise<{ messageId: string | null; recipientId: string | null }>;

  /** Respuesta pública: POST /{commentId}/replies. */
  responderComentario(params: { commentId: string; texto: string }): Promise<{ id: string | null }>;

  /**
   * GET /{igUserId}/media?fields=id,caption,media_type,media_url,thumbnail_url,permalink,timestamp:
   * publicaciones y reels de la cuenta (más recientes primero).
   */
  listarMedia(params: { igUserId: string; limite?: number }): Promise<Media[]>;

  /**
   * GET /{igsid}?fields=name,username,profile_pic,is_user_follow_business: perfil de alguien que le
   * escribió a la cuenta (solo funciona con personas que iniciaron la conversación).
   */
  obtenerPerfil(params: { igsid: string }): Promise<PerfilUsuario>;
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
