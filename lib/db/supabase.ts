import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { NuevoContacto, ComentarioPendiente, Conversacion, Mensaje, Cuenta, NuevoComentario, NuevoEnvio, Regla, Repositorio, ResultadoComentario } from "./tipos";

const VIOLACION_UNIQUE = "23505";
const COLUMNAS_CONVERSACION =
  "id, cuenta_id, ig_scoped_id, username, ultimo_mensaje_usuario, ultimo_mensaje_texto, ultimo_mensaje_en, bot_pausado_hasta, bot_activo, nombre, foto_url, sigue_cuenta, perfil_actualizado_en";
const COLUMNAS_MENSAJE = "id, cuenta_id, conversacion_id, mid, direccion, origen, texto, estado, error, fecha, creado_en";
const COLUMNAS_CUENTA =
  "id, ig_user_id, nombre, token_cifrado, token_expira, token_actualizado_en, n8n_webhook_url, activa, token_error, token_error_en, pausa_bot_horas, username";
export const COLUMNAS_REGLA_MOTOR =
  "id, cuenta_id, reel_id, palabra_clave, palabras_clave, mensaje, link, respuesta_publica, respuestas_publicas, no_repetir, activa, archivo_token, archivo_nombre, disparadores, con_boton, boton_mensaje, boton_texto, pedir_seguir, codigo";
const COLUMNAS_COMENTARIO =
  "cuenta_id, comment_id, media_id, ig_user_id, username, texto, fecha_comentario, intentos, resultado, creado_en, actualizado_en";

export function crearClienteSupabase(url: string, serviceRoleKey: string): SupabaseClient {
  return createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

function fallar(operacion: string, error: { message: string }): never {
  throw new Error(`${operacion}: ${error.message}`);
}

export function crearRepositorioSupabase(db: SupabaseClient): Repositorio {
  return {
    // --- cuentas ---
    async obtenerCuentaPorIgId(igUserId) {
      const { data, error } = await db.from("cuentas").select(COLUMNAS_CUENTA).eq("ig_user_id", igUserId).maybeSingle();
      if (error) fallar("obtenerCuentaPorIgId", error);
      return (data as Cuenta | null) ?? null;
    },

    async obtenerCuentaPorId(id) {
      const { data, error } = await db.from("cuentas").select(COLUMNAS_CUENTA).eq("id", id).maybeSingle();
      if (error) fallar("obtenerCuentaPorId", error);
      return (data as Cuenta | null) ?? null;
    },

    async listarCuentasActivas() {
      const { data, error } = await db.from("cuentas").select(COLUMNAS_CUENTA).eq("activa", true).order("id");
      if (error) fallar("listarCuentasActivas", error);
      return (data ?? []) as Cuenta[];
    },

    // --- comment to DM ---
    async reglasActivas(cuentaId): Promise<Regla[]> {
      const { data, error } = await db
        .from("reglas")
        .select(COLUMNAS_REGLA_MOTOR)
        .eq("cuenta_id", cuentaId)
        .eq("activa", true)
        .order("id", { ascending: true });
      if (error) fallar("reglasActivas", error);
      return (data ?? []) as Regla[];
    },

    async reclamarComentario(c: NuevoComentario) {
      const { error } = await db.from("comentarios_procesados").insert({ ...c, resultado: "pendiente" });
      if (!error) return true;
      if (error.code === VIOLACION_UNIQUE) return false;
      fallar("reclamarComentario", error);
    },

    async marcarComentario(commentId: string, resultado: ResultadoComentario, reglaId?: number | null, proximoIntento?: Date | null) {
      const cambios: Record<string, unknown> = { resultado };
      if (reglaId !== undefined) cambios.regla_id = reglaId;
      if (proximoIntento !== undefined) cambios.proximo_intento = proximoIntento?.toISOString() ?? null;
      const { error } = await db.from("comentarios_procesados").update(cambios).eq("comment_id", commentId);
      if (error) fallar("marcarComentario", error);
    },

    async registrarEnvio(envio: NuevoEnvio) {
      const { error } = await db.from("envios_dm").insert(envio);
      if (error) fallar("registrarEnvio", error);
    },

    async obtenerComentario(commentId) {
      const { data, error } = await db.from("comentarios_procesados").select(COLUMNAS_COMENTARIO).eq("comment_id", commentId).maybeSingle();
      if (error) fallar("obtenerComentario", error);
      return (data as (ComentarioPendiente & { resultado: ResultadoComentario }) | null) ?? null;
    },

    async contarEnvios(commentId) {
      const { count, error } = await db
        .from("envios_dm")
        .select("id", { count: "exact", head: true })
        .eq("comment_id", commentId)
        .eq("tipo", "private_reply");
      if (error) fallar("contarEnvios", error);
      return count ?? 0;
    },

    async yaRecibioRegla(cuentaId, reglaId, igUserId) {
      const { count, error } = await db
        .from("envios_dm")
        .select("id", { count: "exact", head: true })
        .eq("cuenta_id", cuentaId)
        .eq("regla_id", reglaId)
        .eq("ig_user_id", igUserId)
        .eq("estado", "enviado");
      if (error) fallar("yaRecibioRegla", error);
      return (count ?? 0) > 0;
    },

    async marcarErrorToken(cuentaId, mensaje, alertadoEn) {
      const { error } = await db
        .from("cuentas")
        .update({ token_error: mensaje, token_error_en: alertadoEn?.toISOString() ?? null })
        .eq("id", cuentaId);
      if (error) fallar("marcarErrorToken", error);
    },

    // --- cron de pendientes ---
    async comentariosPendientes(antesDe) {
      const { data, error } = await db
        .from("comentarios_procesados")
        .select("cuenta_id, comment_id, media_id, ig_user_id, username, texto, fecha_comentario, intentos, creado_en, actualizado_en")
        .eq("resultado", "pendiente")
        .lt("actualizado_en", antesDe.toISOString())
        .order("creado_en", { ascending: true })
        .limit(200);
      if (error) fallar("comentariosPendientes", error);
      return (data ?? []) as ComentarioPendiente[];
    },

    async reclamarPendiente(commentId, antesDe, intentosVistos) {
      const { data, error } = await db
        .from("comentarios_procesados")
        .update({ intentos: intentosVistos + 1 })
        .eq("comment_id", commentId)
        .eq("resultado", "pendiente")
        .eq("intentos", intentosVistos)
        .lt("actualizado_en", antesDe.toISOString())
        .select("comment_id");
      if (error) fallar("reclamarPendiente", error);
      return (data ?? []).length === 1;
    },

    async comentariosParaReintentar(ahora) {
      const { data, error } = await db
        .from("comentarios_procesados")
        .select(COLUMNAS_COMENTARIO)
        .eq("resultado", "reintentar")
        .lte("proximo_intento", ahora.toISOString())
        .order("proximo_intento", { ascending: true })
        .limit(200);
      if (error) fallar("comentariosParaReintentar", error);
      return (data ?? []) as ComentarioPendiente[];
    },

    async reclamarReintento(commentId, intentosVistos) {
      const { data, error } = await db
        .from("comentarios_procesados")
        .update({ resultado: "pendiente", intentos: intentosVistos + 1, proximo_intento: null })
        .eq("comment_id", commentId)
        .eq("resultado", "reintentar")
        .eq("intentos", intentosVistos)
        .select("comment_id");
      if (error) fallar("reclamarReintento", error);
      return (data ?? []).length === 1;
    },

    async existeEnvioExitoso(commentId) {
      const { count, error } = await db
        .from("envios_dm")
        .select("id", { count: "exact", head: true })
        .eq("comment_id", commentId)
        .eq("estado", "enviado");
      if (error) fallar("existeEnvioExitoso", error);
      return (count ?? 0) > 0;
    },

    // --- chatbot ---
    async obtenerOCrearConversacion(cuentaId, igScopedId) {
      const buscar = async () => {
        const { data, error } = await db
          .from("conversaciones")
          .select(COLUMNAS_CONVERSACION)
          .eq("cuenta_id", cuentaId)
          .eq("ig_scoped_id", igScopedId)
          .maybeSingle();
        if (error) fallar("obtenerOCrearConversacion", error);
        return data as Conversacion | null;
      };
      const existente = await buscar();
      if (existente) return existente;
      const { data, error } = await db
        .from("conversaciones")
        .insert({ cuenta_id: cuentaId, ig_scoped_id: igScopedId })
        .select(COLUMNAS_CONVERSACION)
        .single();
      if (!error) return data as Conversacion;
      if (error.code === VIOLACION_UNIQUE) {
        const otra = await buscar(); // carrera: otro proceso la creó
        if (otra) return otra;
      }
      fallar("obtenerOCrearConversacion", error);
    },

    async obtenerConversacion(id) {
      const { data, error } = await db.from("conversaciones").select(COLUMNAS_CONVERSACION).eq("id", id).maybeSingle();
      if (error) fallar("obtenerConversacion", error);
      return (data as Conversacion | null) ?? null;
    },

    async actualizarConversacion(id, cambios) {
      const { error } = await db.from("conversaciones").update(cambios).eq("id", id);
      if (error) fallar("actualizarConversacion", error);
    },

    async insertarMensaje(m) {
      const { data, error } = await db.from("mensajes").insert(m).select("id").single();
      if (!error) return (data as { id: number }).id;
      if (error.code === VIOLACION_UNIQUE) return null;
      fallar("insertarMensaje", error);
    },

    async actualizarMensaje(id, cambios) {
      const { error } = await db.from("mensajes").update(cambios).eq("id", id);
      if (error) fallar("actualizarMensaje", error);
    },

    async historial(conversacionId, limite, excluirId) {
      let q = db.from("mensajes").select(COLUMNAS_MENSAJE).eq("conversacion_id", conversacionId);
      if (excluirId !== undefined) q = q.neq("id", excluirId);
      const { data, error } = await q.order("fecha", { ascending: false }).order("id", { ascending: false }).limit(limite);
      if (error) fallar("historial", error);
      return ((data ?? []) as Mensaje[]).reverse();
    },

    async esEnvioDeLaApp(cuentaId, eco) {
      const desde = eco.desde.toISOString();
      const consultas = [
        db.from("mensajes").select("id", { count: "exact", head: true })
          .eq("cuenta_id", cuentaId).eq("mid", eco.mid).neq("origen", "manual"),
        db.from("envios_dm").select("id", { count: "exact", head: true })
          .eq("cuenta_id", cuentaId).eq("message_id", eco.mid),
      ];
      if (eco.texto) {
        consultas.push(
          db.from("mensajes").select("id", { count: "exact", head: true })
            .eq("cuenta_id", cuentaId).eq("direccion", "saliente").in("origen", ["bot", "panel", "regla"])
            .eq("texto", eco.texto).gte("creado_en", desde),
          db.from("envios_dm").select("id", { count: "exact", head: true })
            .eq("cuenta_id", cuentaId).eq("mensaje", eco.texto).gte("creado_en", desde),
        );
      }
      for (const consulta of consultas) {
        const { count, error } = await consulta;
        if (error) fallar("esEnvioDeLaApp", error);
        if ((count ?? 0) > 0) return true;
      }
      return false;
    },

    // --- contactos ---
    async registrarContacto(c: NuevoContacto) {
      const { fecha, ...resto } = c;
      const { error } = await db.from("contactos").insert({ ...resto, primer_contacto_en: fecha, ultimo_contacto_en: fecha });
      if (!error) return;
      if (error.code !== VIOLACION_UNIQUE) fallar("registrarContacto", error);
      const cambios: Record<string, unknown> = { ultimo_contacto_en: fecha };
      if (c.username) cambios.username = c.username;
      const r = await db.from("contactos").update(cambios).eq("cuenta_id", c.cuenta_id).eq("ig_user_id", c.ig_user_id);
      if (r.error) fallar("registrarContacto", r.error);
      // Si escribió primero y luego le respondió una regla: esa regla (y su reel) queda como origen.
      if (c.regla_id !== null) {
        const o = await db
          .from("contactos")
          .update({ regla_id: c.regla_id, media_id: c.media_id })
          .eq("cuenta_id", c.cuenta_id)
          .eq("ig_user_id", c.ig_user_id)
          .is("regla_id", null);
        if (o.error) fallar("registrarContacto", o.error);
      }
    },

    async guardarEmailContacto(cuentaId, igUserId, email, fecha) {
      const { error } = await db
        .from("contactos")
        .update({ email, email_en: fecha })
        .eq("cuenta_id", cuentaId)
        .eq("ig_user_id", igUserId);
      if (error) fallar("guardarEmailContacto", error);
    },

    // --- botón antes del kit ---
    async obtenerRegla(cuentaId, id) {
      const { data, error } = await db.from("reglas").select(COLUMNAS_REGLA_MOTOR).eq("cuenta_id", cuentaId).eq("id", id).maybeSingle();
      if (error) fallar("obtenerRegla", error);
      return (data as Regla | null) ?? null;
    },

    async kitEntregado(cuentaId, reglaId, igUserId, commentId) {
      let q = db
        .from("envios_dm")
        .select("id", { count: "exact", head: true })
        .eq("cuenta_id", cuentaId)
        .eq("regla_id", reglaId)
        .eq("ig_user_id", igUserId)
        .eq("tipo", "kit")
        .eq("estado", "enviado");
      if (commentId) q = q.eq("comment_id", commentId);
      const { count, error } = await q;
      if (error) fallar("kitEntregado", error);
      return (count ?? 0) > 0;
    },
  };
}
