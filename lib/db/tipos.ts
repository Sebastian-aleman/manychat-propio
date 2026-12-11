export interface Regla {
  id: number;
  reel_id: string | null;
  palabra_clave: string;
  mensaje: string;
  link: string | null;
  respuesta_publica: string | null;
  activa: boolean;
}

export type ResultadoComentario = "pendiente" | "sin_coincidencia" | "expirado" | "enviado" | "error";

export interface NuevoComentario {
  comment_id: string;
  media_id: string | null;
  ig_user_id: string | null;
  username: string | null;
  texto: string;
}

export interface NuevoEnvio {
  comment_id: string;
  regla_id: number;
  ig_user_id: string | null;
  username: string | null;
  mensaje: string;
  estado: "enviado" | "error";
  error: string | null;
  message_id: string | null;
  respuesta_publica: string | null;
  respuesta_publica_estado: "omitida" | "enviada" | "error";
  respuesta_publica_error: string | null;
}

export interface TokenGuardado {
  access_token: string;
  expira_en: string | null;
  actualizado_en: string;
}

/** Acceso a datos. Implementación real en ./supabase.ts; en tests, ./memoria.ts. */
export interface Repositorio {
  reglasActivas(): Promise<Regla[]>;
  /**
   * Registra el comentario como procesado. Devuelve false si ya existía
   * (comment_id duplicado): en ese caso NO se debe enviar nada.
   */
  reclamarComentario(comentario: NuevoComentario): Promise<boolean>;
  marcarComentario(commentId: string, resultado: ResultadoComentario, reglaId?: number | null): Promise<void>;
  registrarEnvio(envio: NuevoEnvio): Promise<void>;
  obtenerToken(): Promise<TokenGuardado | null>;
  guardarToken(accessToken: string, expiraEn: Date | null): Promise<void>;
}
