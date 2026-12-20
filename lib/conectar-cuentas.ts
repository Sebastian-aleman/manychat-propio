import { randomBytes, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cifrar } from "@/lib/cifrado";
import type { CuentaConectable } from "@/lib/instagram/client";

export const COOKIE_ESTADO_LOGIN = "meta_login_estado";

export function nuevoEstado(): string {
  return randomBytes(24).toString("base64url");
}

/** Compara el `state` del callback con el de la cookie (protección CSRF del login). */
export function estadoValido(recibido: string | null, guardado: string | undefined): boolean {
  if (!recibido || !guardado) return false;
  const a = Buffer.from(recibido);
  const b = Buffer.from(guardado);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Acceso mínimo a la tabla cuentas (inyectable en tests). */
export interface DbCuentasLogin {
  buscarPorIgId(igUserId: string): Promise<{ id: number } | null>;
  insertar(fila: Record<string, unknown>): Promise<void>;
  actualizar(id: number, fila: Record<string, unknown>): Promise<void>;
}

export function dbCuentasSupabase(db: SupabaseClient): DbCuentasLogin {
  return {
    async buscarPorIgId(igUserId) {
      const { data, error } = await db.from("cuentas").select("id").eq("ig_user_id", igUserId).maybeSingle();
      if (error) throw new Error(`buscarCuenta: ${error.message}`);
      return (data as { id: number } | null) ?? null;
    },
    async insertar(fila) {
      const { error } = await db.from("cuentas").insert(fila);
      if (error) throw new Error(`insertarCuenta: ${error.message}`);
    },
    async actualizar(id, fila) {
      const { error } = await db.from("cuentas").update(fila).eq("id", id);
      if (error) throw new Error(`actualizarCuenta: ${error.message}`);
    },
  };
}

export interface ResultadoConexion {
  creadas: string[];
  actualizadas: string[];
}

/**
 * Guarda (o actualiza) cada cuenta de Instagram que devolvió el login, con el token de la página
 * cifrado. En una cuenta que ya existía solo cambia el token, el username y la página: conserva su
 * nombre, su URL de n8n, si está activa y sus reglas/envíos.
 */
export async function guardarCuentasConectadas(
  db: DbCuentasLogin,
  clave: Buffer,
  cuentas: CuentaConectable[],
  ahora: Date,
): Promise<ResultadoConexion> {
  const resultado: ResultadoConexion = { creadas: [], actualizadas: [] };
  for (const c of cuentas) {
    const comun = {
      token_cifrado: cifrar(c.pageToken, clave),
      token_expira: null,
      token_actualizado_en: ahora.toISOString(),
      token_error: null,
      token_error_en: null,
      username: c.username,
      page_id: c.pageId,
      conectada_con: "facebook_login",
    };
    const nombre = c.username ? `@${c.username}` : c.pageNombre || c.igUserId;
    const existente = await db.buscarPorIgId(c.igUserId);
    if (existente) {
      await db.actualizar(existente.id, comun);
      resultado.actualizadas.push(nombre);
    } else {
      await db.insertar({ ...comun, ig_user_id: c.igUserId, nombre, activa: true });
      resultado.creadas.push(nombre);
    }
  }
  return resultado;
}
