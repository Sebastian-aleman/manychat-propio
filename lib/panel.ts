import { cookies } from "next/headers";
import { claveCifrado, configInstagram, configSupabase, opcional } from "@/lib/config";
import { listarCuentas, type CuentaPanel } from "@/lib/db/panel";
import { crearClienteSupabase, crearRepositorioSupabase } from "@/lib/db/supabase";
import { crearClienteInstagram } from "@/lib/instagram/client";
import type { Media } from "@/lib/instagram/tipos";
import { describirError } from "@/lib/motor/procesar-comentario";
import { tokenDeCuenta } from "@/lib/token";

export const COOKIE_CUENTA = "cuenta_panel";

/** Cliente con service role. Solo después de requerirAdmin(). */
export function dbPanel() {
  const { url, serviceRoleKey } = configSupabase();
  return crearClienteSupabase(url, serviceRoleKey);
}

/** Cuentas y la seleccionada (cookie). Sin cuentas → actual null. */
export async function contextoPanel(): Promise<{ db: ReturnType<typeof dbPanel>; cuentas: CuentaPanel[]; actual: CuentaPanel | null }> {
  const db = dbPanel();
  const cuentas = await listarCuentas(db);
  const elegida = Number((await cookies()).get(COOKIE_CUENTA)?.value);
  const actual = cuentas.find((c) => c.id === elegida) ?? cuentas.find((c) => c.activa) ?? cuentas[0] ?? null;
  return { db, cuentas, actual };
}

/** Reels/publicaciones de la cuenta vía GET /{ig_user_id}/media. Nunca lanza: devuelve el error para mostrarlo. */
export async function mediaDeCuenta(cuentaId: number): Promise<{ media: Media[]; error: string | null }> {
  try {
    const repo = crearRepositorioSupabase(dbPanel());
    const cuenta = await repo.obtenerCuentaPorId(cuentaId);
    if (!cuenta) return { media: [], error: "Cuenta no encontrada" };
    const clave = claveCifrado();
    const ig = configInstagram();
    const cliente = crearClienteInstagram({
      apiBaseUrl: ig.apiBaseUrl,
      apiVersion: ig.apiVersion,
      obtenerToken: async () => tokenDeCuenta(cuenta, clave),
    });
    return { media: await cliente.listarMedia({ igUserId: cuenta.ig_user_id, limite: 50 }), error: null };
  } catch (error) {
    return { media: [], error: describirError(error) };
  }
}

const formato = () =>
  new Intl.DateTimeFormat("es", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: opcional("ZONA_HORARIA") ?? "UTC",
  });

export function fechaCorta(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return formato().format(new Date(iso));
  } catch {
    return iso;
  }
}

export function recortar(texto: string | null | undefined, max = 80): string {
  if (!texto) return "";
  return texto.length > max ? `${texto.slice(0, max - 1)}…` : texto;
}
