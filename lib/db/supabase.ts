import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ComentarioPendiente, Cuenta, NuevoComentario, NuevoEnvio, Regla, Repositorio, ResultadoComentario } from "./tipos";

const VIOLACION_UNIQUE = "23505";
const COLUMNAS_CUENTA =
  "id, ig_user_id, nombre, token_cifrado, token_expira, token_actualizado_en, n8n_webhook_url, activa";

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

    async guardarTokenCuenta(cuentaId, tokenCifrado, expiraEn) {
      const { error } = await db
        .from("cuentas")
        .update({
          token_cifrado: tokenCifrado,
          token_expira: expiraEn ? expiraEn.toISOString() : null,
          token_actualizado_en: new Date().toISOString(),
        })
        .eq("id", cuentaId);
      if (error) fallar("guardarTokenCuenta", error);
    },

    // --- comment to DM ---
    async reglasActivas(cuentaId): Promise<Regla[]> {
      const { data, error } = await db
        .from("reglas")
        .select("id, cuenta_id, reel_id, palabra_clave, mensaje, link, respuesta_publica, activa")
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

    async marcarComentario(commentId: string, resultado: ResultadoComentario, reglaId?: number | null) {
      const cambios: Record<string, unknown> = { resultado };
      if (reglaId !== undefined) cambios.regla_id = reglaId;
      const { error } = await db.from("comentarios_procesados").update(cambios).eq("comment_id", commentId);
      if (error) fallar("marcarComentario", error);
    },

    async registrarEnvio(envio: NuevoEnvio) {
      const { error } = await db.from("envios_dm").insert(envio);
      if (error) fallar("registrarEnvio", error);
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

    async existeEnvioExitoso(commentId) {
      const { count, error } = await db
        .from("envios_dm")
        .select("id", { count: "exact", head: true })
        .eq("comment_id", commentId)
        .eq("estado", "enviado");
      if (error) fallar("existeEnvioExitoso", error);
      return (count ?? 0) > 0;
    },
  };
}
