export interface Cuenta {
  id: number;
  ig_user_id: string;
  nombre: string;
  token_cifrado: string | null;
  token_expira: string | null;
  token_actualizado_en: string | null;
  n8n_webhook_url: string | null;
  activa: boolean;
  /** Último error de token que devolvió Meta (código 190 / HTTP 401). null = sin problemas. */
  token_error?: string | null;
  /** Última vez que se alertó por ese error (para no repetir la alerta). */
  token_error_en?: string | null;
  /** Horas que se pausa el bot al contestar a mano. null = PAUSA_BOT_HORAS. */
  pausa_bot_horas?: number | null;
  username?: string | null;
}

/** Qué dispara una regla. */
export type Disparador = "comentario" | "dm" | "historia_respuesta" | "historia_mencion";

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
  /** Sinónimos. Vacío o ausente = solo palabra_clave. */
  palabras_clave?: string[] | null;
  /** No mandar esta regla dos veces a la misma persona. */
  no_repetir?: boolean | null;
  /** Variantes de la respuesta pública (se elige una al azar). Vacío = respuesta_publica. */
  respuestas_publicas?: string[] | null;
  /** Por defecto ["comentario"]. */
  disparadores?: Disparador[] | null;
  /** Primero un mensaje con botón; el kit se entrega al tocarlo. */
  con_boton?: boolean | null;
  boton_texto?: string | null;
  boton_mensaje?: string | null;
  /** Pedir que siga la cuenta antes de entregar el kit (solo con botón). */
  pedir_seguir?: boolean | null;
  /** Código del link rastreable: /r/<codigo> (link) y /r/<codigo>/archivo (archivo). */
  codigo?: string | null;
}

export type ResultadoComentario =
  | "pendiente"
  | "sin_coincidencia"
  | "expirado"
  | "enviado"
  | "error"
  /** La persona ya había recibido esta regla (no_repetir). */
  | "repetido"
  /** Falló por un error temporal de Meta: la cola lo reintenta en proximo_intento. */
  | "reintentar";

/** temporal = Meta lo rechazó y se puede reintentar; incierto = no se sabe si llegó; token = token inválido. */
export type TipoError = "temporal" | "definitivo" | "incierto" | "token";

/** Qué se mandó: la private reply del comentario, el kit tras el botón, o un DM por una regla de mensaje. */
export type TipoEnvio = "private_reply" | "kit" | "dm";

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
  /** null en los envíos por DM/historia (no vienen de un comentario). */
  comment_id: string | null;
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
  /** Número de intento (1 = el primero). */
  intento?: number;
  error_tipo?: TipoError | null;
  tipo?: TipoEnvio;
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
  nombre?: string | null;
  foto_url?: string | null;
  /** ¿Sigue a la cuenta? (is_user_follow_business). null = no se sabe. */
  sigue_cuenta?: boolean | null;
  perfil_actualizado_en?: string | null;
}

export type CambiosConversacion = Partial<
  Pick<
    Conversacion,
    | "username"
    | "ultimo_mensaje_usuario"
    | "ultimo_mensaje_texto"
    | "ultimo_mensaje_en"
    | "bot_pausado_hasta"
    | "bot_activo"
    | "nombre"
    | "foto_url"
    | "sigue_cuenta"
    | "perfil_actualizado_en"
  >
>;

export type EstadoMensaje = "recibido" | "respondido" | "sin_respuesta" | "enviando" | "enviado" | "error";

export interface NuevoMensaje {
  cuenta_id: number;
  conversacion_id: number;
  mid: string | null;
  direccion: "entrante" | "saliente";
  /** manual = escrito por ti desde Instagram; panel = escrito por ti desde el panel. */
  origen: "usuario" | "bot" | "manual" | "panel" | "regla";
  texto: string | null;
  estado: EstadoMensaje;
  error?: string | null;
  fecha: string;
}

export interface Mensaje extends NuevoMensaje {
  id: number;
  creado_en: string;
}

export interface NuevoContacto {
  cuenta_id: number;
  ig_user_id: string;
  username: string | null;
  origen: "comentario" | "dm" | "historia";
  regla_id: number | null;
  media_id: string | null;
  fecha: string;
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
  marcarComentario(
    commentId: string,
    resultado: ResultadoComentario,
    reglaId?: number | null,
    proximoIntento?: Date | null,
  ): Promise<void>;
  registrarEnvio(envio: NuevoEnvio): Promise<void>;
  /** Datos guardados del comentario (para reintentarlo). */
  obtenerComentario(commentId: string): Promise<(ComentarioPendiente & { resultado: ResultadoComentario }) | null>;
  /** Intentos de private reply ya registrados para el comentario (filas de envios_dm). */
  contarEnvios(commentId: string): Promise<number>;
  /** ¿La persona ya recibió un DM exitoso de esta regla? (no_repetir) */
  yaRecibioRegla(cuentaId: number, reglaId: number, igUserId: string): Promise<boolean>;
  /** Guarda el error de token de la cuenta y cuándo se alertó por última vez (null = sin error). */
  marcarErrorToken(cuentaId: number, error: string | null, alertadoEn: Date | null): Promise<void>;

  // --- cron de pendientes ---
  /** Comentarios en "pendiente" cuya última actualización es anterior a `antesDe`. */
  comentariosPendientes(antesDe: Date): Promise<ComentarioPendiente[]>;
  /**
   * Reclama un pendiente para reprocesarlo (sube `intentos` y `actualizado_en`) solo si sigue
   * pendiente, viejo y con los mismos `intentos`. Devuelve false si otro proceso lo tomó antes.
   */
  reclamarPendiente(commentId: string, antesDe: Date, intentosVistos: number): Promise<boolean>;
  existeEnvioExitoso(commentId: string): Promise<boolean>;
  /** Comentarios en "reintentar" cuyo proximo_intento ya llegó. */
  comentariosParaReintentar(ahora: Date): Promise<ComentarioPendiente[]>;
  /** Pasa un "reintentar" a "pendiente" (atómico). false si otro proceso lo tomó. */
  reclamarReintento(commentId: string, intentosVistos: number): Promise<boolean>;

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

  // --- contactos ---
  /** Crea el contacto (con la regla/reel de origen) o, si ya existía, actualiza username y último contacto. */
  registrarContacto(c: NuevoContacto): Promise<void>;
  guardarEmailContacto(cuentaId: number, igUserId: string, email: string, fecha: string): Promise<void>;

  // --- botón antes del kit ---
  obtenerRegla(cuentaId: number, id: number): Promise<Regla | null>;
  /** ¿Ya se entregó el kit de este comentario/regla a esta persona? */
  kitEntregado(cuentaId: number, reglaId: number, igUserId: string, commentId: string | null): Promise<boolean>;
}
