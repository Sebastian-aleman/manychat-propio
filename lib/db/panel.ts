import type { FilaClic, FilaComentario, FilaEnvio } from "@/lib/estadisticas";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DatosArchivo } from "@/lib/archivos";
import type { Conversacion, Disparador, Mensaje, Regla } from "./tipos";

/** Consultas del panel (service role). Llamar SOLO después de requerirAdmin(). */

export interface CuentaPanel {
  id: number;
  ig_user_id: string;
  nombre: string;
  tiene_token: boolean;
  token_expira: string | null;
  token_actualizado_en: string | null;
  n8n_webhook_url: string | null;
  activa: boolean;
  token_error: string | null;
  pausa_bot_horas: number | null;
  username: string | null;
  conectada_con: "suat" | "facebook_login";
}

export interface EnvioPanel {
  id: number;
  comment_id: string | null;
  media_id: string | null;
  regla_id: number | null;
  username: string | null;
  mensaje: string;
  estado: "enviado" | "error";
  error: string | null;
  respuesta_publica_estado: "omitida" | "enviada" | "error";
  respuesta_publica_error: string | null;
  creado_en: string;
  intento: number;
  error_tipo: "temporal" | "definitivo" | "incierto" | "token" | null;
  tipo: "private_reply" | "kit" | "dm";
  /** Estado actual del comentario (para saber si está en la cola o ya se envió en otro intento). */
  comentario: { resultado: string; proximo_intento: string | null } | null;
}

export interface DatosRegla {
  reel_id: string | null;
  palabra_clave: string;
  palabras_clave: string[];
  mensaje: string;
  link: string | null;
  respuesta_publica: string | null;
  respuestas_publicas: string[];
  no_repetir: boolean;
  disparadores: Disparador[];
  con_boton: boolean;
  boton_mensaje: string | null;
  boton_texto: string | null;
  pedir_seguir: boolean;
  /** null = se genera al guardar a partir de la palabra clave. */
  codigo: string | null;
  activa: boolean;
}

function revisar<T>(operacion: string, r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(`${operacion}: ${r.error.message}`);
  return r.data;
}

export async function listarCuentas(db: SupabaseClient): Promise<CuentaPanel[]> {
  const filas = revisar(
    "listarCuentas",
    await db
      .from("cuentas")
      .select(
        "id, ig_user_id, nombre, token_cifrado, token_expira, token_actualizado_en, n8n_webhook_url, activa, token_error, pausa_bot_horas, username, conectada_con",
      )
      .neq("ig_user_id", "MIGRAR")
      .order("id"),
  ) as Array<CuentaPanel & { token_cifrado: string | null }>;
  // El token cifrado nunca sale del servidor.
  return filas.map(({ token_cifrado, ...c }) => ({ ...c, tiene_token: Boolean(token_cifrado?.startsWith("v1:")) }));
}

// --- reglas ---
const COLUMNAS_REGLA =
  "id, cuenta_id, reel_id, palabra_clave, palabras_clave, mensaje, link, respuesta_publica, respuestas_publicas, no_repetir, disparadores, con_boton, boton_mensaje, boton_texto, pedir_seguir, codigo, activa, archivo_ruta, archivo_nombre, archivo_tipo, archivo_tamano, archivo_token";

/** Regla con todos los datos del archivo (solo en el panel; la ruta del bucket no sale del servidor salvo aquí). */
export type ReglaPanel = Regla & DatosArchivo;

export async function listarReglas(db: SupabaseClient, cuentaId: number): Promise<ReglaPanel[]> {
  return revisar(
    "listarReglas",
    await db.from("reglas").select(COLUMNAS_REGLA).eq("cuenta_id", cuentaId).order("activa", { ascending: false }).order("id"),
  ) as ReglaPanel[];
}

export async function obtenerRegla(db: SupabaseClient, cuentaId: number, id: number): Promise<ReglaPanel | null> {
  return revisar(
    "obtenerRegla",
    await db.from("reglas").select(COLUMNAS_REGLA).eq("cuenta_id", cuentaId).eq("id", id).maybeSingle(),
  ) as ReglaPanel | null;
}

export async function crearRegla(db: SupabaseClient, cuentaId: number, datos: DatosRegla & Partial<DatosArchivo>): Promise<void> {
  revisar("crearRegla", await db.from("reglas").insert({ ...datos, cuenta_id: cuentaId }));
}

export async function actualizarRegla(db: SupabaseClient, cuentaId: number, id: number, datos: Partial<DatosRegla & DatosArchivo>) {
  revisar("actualizarRegla", await db.from("reglas").update(datos).eq("cuenta_id", cuentaId).eq("id", id));
}

/** Borra la regla. Los envíos que la usaron se conservan (regla_id queda null por la FK). */
export async function borrarRegla(db: SupabaseClient, cuentaId: number, id: number): Promise<void> {
  revisar("borrarRegla", await db.from("reglas").delete().eq("cuenta_id", cuentaId).eq("id", id));
}

// --- envíos ---
export async function listarEnvios(
  db: SupabaseClient,
  cuentaId: number,
  filtros: { mediaId?: string; estado?: string; reglaId?: number },
): Promise<EnvioPanel[]> {
  let q = db
    .from("envios_dm")
    .select(
      "id, comment_id, media_id, regla_id, username, mensaje, estado, error, respuesta_publica_estado, respuesta_publica_error, creado_en, intento, error_tipo, tipo, comentario:comentarios_procesados(resultado, proximo_intento)",
    )
    .eq("cuenta_id", cuentaId);
  if (filtros.mediaId) q = q.eq("media_id", filtros.mediaId);
  if (filtros.estado === "enviado" || filtros.estado === "error") q = q.eq("estado", filtros.estado);
  if (filtros.reglaId) q = q.eq("regla_id", filtros.reglaId);
  const filas = revisar("listarEnvios", await q.order("creado_en", { ascending: false }).limit(200)) as unknown as Array<
    Omit<EnvioPanel, "comentario"> & { comentario: EnvioPanel["comentario"] | EnvioPanel["comentario"][] }
  >;
  // La relación con comentarios_procesados es de uno a uno, pero el cliente sin tipos la ve como lista.
  return filas.map((f) => ({ ...f, comentario: Array.isArray(f.comentario) ? (f.comentario[0] ?? null) : f.comentario }));
}

/** Reels/publicaciones que tienen envíos (para el filtro). */
export async function reelsConEnvios(db: SupabaseClient, cuentaId: number): Promise<string[]> {
  const filas = revisar(
    "reelsConEnvios",
    await db.from("envios_dm").select("media_id").eq("cuenta_id", cuentaId).not("media_id", "is", null).limit(2000),
  ) as Array<{ media_id: string }>;
  return [...new Set(filas.map((f) => f.media_id))];
}

// --- conversaciones ---
const COLUMNAS_CONVERSACION =
  "id, cuenta_id, ig_scoped_id, username, ultimo_mensaje_usuario, ultimo_mensaje_texto, ultimo_mensaje_en, bot_pausado_hasta, bot_activo, nombre, foto_url, sigue_cuenta, perfil_actualizado_en";

export async function listarConversaciones(db: SupabaseClient, cuentaId: number): Promise<Conversacion[]> {
  return revisar(
    "listarConversaciones",
    await db
      .from("conversaciones")
      .select(COLUMNAS_CONVERSACION)
      .eq("cuenta_id", cuentaId)
      .order("ultimo_mensaje_en", { ascending: false, nullsFirst: false })
      .limit(200),
  ) as Conversacion[];
}

export async function obtenerConversacionPanel(db: SupabaseClient, cuentaId: number, id: number) {
  return revisar(
    "obtenerConversacion",
    await db.from("conversaciones").select(COLUMNAS_CONVERSACION).eq("cuenta_id", cuentaId).eq("id", id).maybeSingle(),
  ) as Conversacion | null;
}

export async function mensajesDeConversacion(db: SupabaseClient, conversacionId: number): Promise<Mensaje[]> {
  const filas = revisar(
    "mensajesDeConversacion",
    await db
      .from("mensajes")
      .select("id, cuenta_id, conversacion_id, mid, direccion, origen, texto, estado, error, fecha, creado_en")
      .eq("conversacion_id", conversacionId)
      .order("fecha", { ascending: false })
      .order("id", { ascending: false })
      .limit(1000),
  ) as Mensaje[];
  return filas.reverse();
}

export interface CambiosCuenta {
  nombre?: string;
  n8n_webhook_url?: string | null;
  pausa_bot_horas?: number | null;
  activa?: boolean;
}

export async function actualizarCuenta(db: SupabaseClient, id: number, cambios: CambiosCuenta): Promise<void> {
  revisar("actualizarCuenta", await db.from("cuentas").update(cambios).eq("id", id));
}

/** Reactivar = bot_activo y sin pausa temporal. Pausar = bot_activo false (hasta reactivarlo). */
export async function cambiarBot(db: SupabaseClient, cuentaId: number, id: number, activo: boolean) {
  revisar(
    "cambiarBot",
    await db
      .from("conversaciones")
      .update(activo ? { bot_activo: true, bot_pausado_hasta: null } : { bot_activo: false })
      .eq("cuenta_id", cuentaId)
      .eq("id", id),
  );
}

// --- estadísticas ---
/** Máximo de filas por tabla que se leen para las estadísticas de un periodo. */
export const MAX_FILAS_ESTADISTICAS = 20_000;

export async function datosEstadisticas(
  db: SupabaseClient,
  cuentaId: number,
  desde: Date,
): Promise<{ comentarios: FilaComentario[]; envios: FilaEnvio[]; clics: FilaClic[]; recortado: boolean }> {
  const iso = desde.toISOString();
  const [comentarios, envios, clics] = await Promise.all([
    db
      .from("comentarios_procesados")
      .select("media_id, regla_id, resultado, creado_en")
      .eq("cuenta_id", cuentaId)
      .gte("creado_en", iso)
      .not("regla_id", "is", null)
      .limit(MAX_FILAS_ESTADISTICAS),
    db
      .from("envios_dm")
      .select("regla_id, media_id, estado, respuesta_publica_estado, creado_en")
      .eq("cuenta_id", cuentaId)
      .gte("creado_en", iso)
      .limit(MAX_FILAS_ESTADISTICAS),
    db.from("clics").select("regla_id, creado_en").eq("cuenta_id", cuentaId).gte("creado_en", iso).limit(MAX_FILAS_ESTADISTICAS),
  ]);
  const c = revisar("estadisticas.comentarios", comentarios) as FilaComentario[];
  const e = revisar("estadisticas.envios", envios) as FilaEnvio[];
  const k = revisar("estadisticas.clics", clics) as FilaClic[];
  return { comentarios: c, envios: e, clics: k, recortado: [c, e, k].some((l) => l.length >= MAX_FILAS_ESTADISTICAS) };
}

// --- contactos ---
export interface ContactoPanel {
  id: number;
  ig_user_id: string;
  username: string | null;
  origen: "comentario" | "dm" | "historia";
  regla_id: number | null;
  media_id: string | null;
  email: string | null;
  email_en: string | null;
  primer_contacto_en: string;
  ultimo_contacto_en: string;
}

const COLUMNAS_CONTACTO = "id, ig_user_id, username, origen, regla_id, media_id, email, email_en, primer_contacto_en, ultimo_contacto_en";
export const MAX_CONTACTOS_CSV = 50_000;

export async function listarContactos(
  db: SupabaseClient,
  cuentaId: number,
  filtro: { buscar?: string | null; soloConEmail?: boolean; limite?: number } = {},
): Promise<ContactoPanel[]> {
  let q = db.from("contactos").select(COLUMNAS_CONTACTO).eq("cuenta_id", cuentaId);
  const buscar = filtro.buscar?.trim().replace(/[%,()*\\]/g, "");
  if (buscar) q = q.or(`username.ilike.%${buscar}%,email.ilike.%${buscar}%`);
  if (filtro.soloConEmail) q = q.not("email", "is", null);
  return revisar(
    "listarContactos",
    await q.order("ultimo_contacto_en", { ascending: false }).limit(filtro.limite ?? 200),
  ) as ContactoPanel[];
}
