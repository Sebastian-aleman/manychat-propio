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
  /** Archivo adjunto: se manda como link /archivo/<token> (ver lib/archivos.ts). */
  archivo_token?: string | null;
  archivo_nombre?: string | null;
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

export interface ComentarioPendiente extends NuevoComentario {
  intentos: number;
  creado_en: string;
  actualizado_en: string;
}

export interface Conversacion {
  id: number;
  cuenta_id: number;
  ig_scoped_id: string;
  username: string | null;
  ultimo_mensaje_usuario: string | null;
  ultimo_mensaje_texto: string | null;
  ultimo_mensaje_en: string | null;
  bot_pausado_hasta: string | null;
  bot_activo: boolean;
}

export type CambiosConversacion = Partial<
  Pick<
    Conversacion,
    "username" | "ultimo_mensaje_usuario" | "ultimo_mensaje_texto" | "ultimo_mensaje_en" | "bot_pausado_hasta" | "bot_activo"
  >
>;

export type EstadoMensaje = "recibido" | "respondido" | "sin_respuesta" | "enviando" | "enviado" | "error";

export interface NuevoMensaje {
  cuenta_id: number;
  conversacion_id: number;
  mid: string | null;
  direccion: "entrante" | "saliente";
  origen: "usuario" | "bot" | "manual";
  texto: string | null;
  estado: EstadoMensaje;
  error?: string | null;
  fecha: string;
}

export interface Mensaje extends NuevoMensaje {
  id: number;
  creado_en: string;
}

/** Acceso a datos. Implementación real en ./supabase.ts; en tests, ./memoria.ts. */
export interface Repositorio {
  // --- cuentas ---
  obtenerCuentaPorIgId(igUserId: string): Promise<Cuenta | null>;
  obtenerCuentaPorId(id: number): Promise<Cuenta | null>;
  listarCuentasActivas(): Promise<Cuenta[]>;

  // --- comment to DM ---
  reglasActivas(cuentaId: number): Promise<Regla[]>;
  /**
   * Registra el comentario como procesado. Devuelve false si ya existía
   * (comment_id duplicado): en ese caso NO se debe enviar nada.
   */
  reclamarComentario(comentario: NuevoComentario): Promise<boolean>;
  marcarComentario(commentId: string, resultado: ResultadoComentario, reglaId?: number | null): Promise<void>;
  registrarEnvio(envio: NuevoEnvio): Promise<void>;

  // --- cron de pendientes ---
  /** Comentarios en "pendiente" cuya última actualización es anterior a `antesDe`. */
  comentariosPendientes(antesDe: Date): Promise<ComentarioPendiente[]>;
  /**
   * Reclama un pendiente para reprocesarlo (sube `intentos` y `actualizado_en`) solo si sigue
   * pendiente, viejo y con los mismos `intentos`. Devuelve false si otro proceso lo tomó antes.
   */
  reclamarPendiente(commentId: string, antesDe: Date, intentosVistos: number): Promise<boolean>;
  existeEnvioExitoso(commentId: string): Promise<boolean>;

  // --- chatbot ---
  obtenerOCrearConversacion(cuentaId: number, igScopedId: string): Promise<Conversacion>;
  obtenerConversacion(id: number): Promise<Conversacion | null>;
  actualizarConversacion(id: number, cambios: CambiosConversacion): Promise<void>;
  /** Inserta un mensaje. Devuelve su id, o null si el `mid` ya existía (duplicado). */
  insertarMensaje(mensaje: NuevoMensaje): Promise<number | null>;
  actualizarMensaje(id: number, cambios: { estado?: EstadoMensaje; error?: string | null; mid?: string | null }): Promise<void>;
  /** Últimos `limite` mensajes de la conversación en orden cronológico, sin `excluirId`. */
  historial(conversacionId: number, limite: number, excluirId?: number): Promise<Mensaje[]>;
  /**
   * ¿Este mensaje (eco) lo mandó esta app? Busca el `mid` en mensajes salientes y en envios_dm,
   * y como respaldo el mismo texto enviado por la app desde `desde`.
   */
  esEnvioDeLaApp(cuentaId: number, eco: { mid: string; texto: string | null; desde: Date }): Promise<boolean>;
}
