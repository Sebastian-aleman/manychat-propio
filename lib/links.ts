import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizar } from "@/lib/motor/normalizar";

/**
 * Links rastreables propios: /r/<codigo> → link de la regla, /r/<codigo>/archivo → su archivo.
 * Cada visita cuenta un clic (salvo los robots que arman la vista previa del link).
 */

export const FORMATO_CODIGO = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** Código a partir de la palabra clave: "Guía Gratis" → "guia-gratis". */
export function codigoDesde(texto: string): string {
  const base = normalizar(texto).replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return (base || "link").slice(0, 30);
}

/** Robots de vista previa (Instagram/Facebook arman la tarjeta del link) y crawlers: no cuentan. */
const ROBOTS = /facebookexternalhit|facebot|meta-externalagent|bot\b|crawler|spider|preview|slurp|curl|wget|python-requests|headless/i;

export function esRobot(userAgent: string | null | undefined): boolean {
  return !userAgent || ROBOTS.test(userAgent);
}

/** Solo se redirige a http(s): evita javascript:, data:, etc. aunque alguien los guarde en la regla. */
export function destinoSeguro(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export interface ReglaDeLink {
  id: number;
  cuenta_id: number;
  link: string | null;
  archivo_token: string | null;
}

export async function reglaPorCodigo(db: SupabaseClient, codigo: string): Promise<ReglaDeLink | null> {
  if (!FORMATO_CODIGO.test(codigo)) return null;
  const { data, error } = await db.from("reglas").select("id, cuenta_id, link, archivo_token").eq("codigo", codigo).maybeSingle();
  if (error) throw new Error(`reglaPorCodigo: ${error.message}`);
  return (data as ReglaDeLink | null) ?? null;
}

/** Registra el clic. Nunca lanza: si falla, la persona igual llega a su link. */
export async function registrarClic(db: SupabaseClient, regla: ReglaDeLink, codigo: string, tipo: "link" | "archivo"): Promise<void> {
  try {
    const { error } = await db.from("clics").insert({ cuenta_id: regla.cuenta_id, regla_id: regla.id, codigo, tipo });
    if (error) console.error("[clics]", error.message);
  } catch (error) {
    console.error("[clics]", error instanceof Error ? error.message : error);
  }
}

/** ¿Ya lo usa otra regla? */
export async function codigoOcupado(db: SupabaseClient, codigo: string, excepto: number | null): Promise<boolean> {
  let q = db.from("reglas").select("id", { count: "exact", head: true }).eq("codigo", codigo);
  if (excepto) q = q.neq("id", excepto);
  const { count, error } = await q;
  if (error) throw new Error(`codigoOcupado: ${error.message}`);
  return (count ?? 0) > 0;
}

/** Código libre: el pedido, o con -2, -3… si ya existe. */
export async function codigoLibre(db: SupabaseClient, deseado: string, excepto: number | null): Promise<string> {
  const base = deseado.slice(0, 34);
  for (let i = 1; i < 50; i++) {
    const candidato = i === 1 ? base : `${base}-${i}`;
    if (!(await codigoOcupado(db, candidato, excepto))) return candidato;
  }
  return `${base}-${Date.now().toString(36)}`;
}
