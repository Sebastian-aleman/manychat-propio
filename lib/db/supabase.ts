import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { NuevoComentario, NuevoEnvio, Regla, Repositorio, ResultadoComentario, TokenGuardado } from "./tipos";

const VIOLACION_UNIQUE = "23505";

export function crearRepositorioSupabase(url: string, serviceRoleKey: string): Repositorio {
  const db: SupabaseClient = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return {
    async reglasActivas(): Promise<Regla[]> {
      const { data, error } = await db
        .from("reglas")
        .select("id, reel_id, palabra_clave, mensaje, link, respuesta_publica, activa")
        .eq("activa", true)
        .order("id", { ascending: true });
      if (error) throw new Error(`reglasActivas: ${error.message}`);
      return (data ?? []) as Regla[];
    },

    async reclamarComentario(c: NuevoComentario): Promise<boolean> {
      const { error } = await db.from("comentarios_procesados").insert({ ...c, resultado: "pendiente" });
      if (!error) return true;
      if (error.code === VIOLACION_UNIQUE) return false;
      throw new Error(`reclamarComentario: ${error.message}`);
    },

    async marcarComentario(commentId: string, resultado: ResultadoComentario, reglaId?: number | null) {
      const cambios: Record<string, unknown> = { resultado };
      if (reglaId !== undefined) cambios.regla_id = reglaId;
      const { error } = await db.from("comentarios_procesados").update(cambios).eq("comment_id", commentId);
      if (error) throw new Error(`marcarComentario: ${error.message}`);
    },

    async registrarEnvio(envio: NuevoEnvio) {
      const { error } = await db.from("envios_dm").insert(envio);
      if (error) throw new Error(`registrarEnvio: ${error.message}`);
    },

    async obtenerToken(): Promise<TokenGuardado | null> {
      const { data, error } = await db
        .from("config_token")
        .select("access_token, expira_en, actualizado_en")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw new Error(`obtenerToken: ${error.message}`);
      return (data as TokenGuardado | null) ?? null;
    },

    async guardarToken(accessToken: string, expiraEn: Date | null) {
      const { error } = await db.from("config_token").upsert({
        id: 1,
        access_token: accessToken,
        expira_en: expiraEn ? expiraEn.toISOString() : null,
        actualizado_en: new Date().toISOString(),
      });
      if (error) throw new Error(`guardarToken: ${error.message}`);
    },
  };
}
