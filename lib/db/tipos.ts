export interface Cuenta {
  id: number;
  ig_user_id: string;
  nombre: string;
  token_cifrado: string | null;
  token_expira: string | null;
  token_actualizado_en: string | null;
  n8n_webhook_url: string | null;
  activa: boolean;
}

export interface Regla {
  id: number;
  cuenta_id: number;
  reel_id: string | null;
  palabra_clave: string;
  mensaje: string;
  link: string | null;
  respuesta_publica: string | null;
  activa: boolean;
}

export type ResultadoComentario = "pendiente" | "sin_coincidencia" | "expirado" | "enviado" | "error";

export interface NuevoComentario {
  cuenta_id: number;
  comment_id: string;
  media_id: string | null;
  ig_user_id: string | null;
  username: string | null;
  texto: string;
  fecha_comentario: string | null;
}

export interface NuevoEnvio {
  cuenta_id: number;
  comment_id: string;
  media_id: string | null;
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

/** Acceso a datos. Implementación real en ./supabase.ts; en tests, ./memoria.ts. */
export interface Repositorio {
  // --- cuentas ---
  obtenerCuentaPorIgId(igUserId: string): Promise<Cuenta | null>;
  obtenerCuentaPorId(id: number): Promise<Cuenta | null>;
  listarCuentasActivas(): Promise<Cuenta[]>;
  guardarTokenCuenta(cuentaId: number, tokenCifrado: string, expiraEn: Date | null): Promise<void>;

  // --- comment to DM ---
  reglasActivas(cuentaId: number): Promise<Regla[]>;
  /**
   * Registra el comentario como procesado. Devuelve false si ya existía
   * (comment_id duplicado): en ese caso NO se debe enviar nada.
   */
  reclamarComentario(comentario: NuevoComentario): Promise<boolean>;
  marcarComentario(commentId: string, resultado: ResultadoComentario, reglaId?: number | null): Promise<void>;
  registrarEnvio(envio: NuevoEnvio): Promise<void>;
}
