import { cache } from "react";
import { unstable_cache } from "next/cache";
import { cookies } from "next/headers";
import { claveCifrado, configInstagram, configSupabase, opcional } from "@/lib/config";
import { listarCuentas, type CuentaPanel } from "@/lib/db/panel";
import { crearClienteSupabase, crearRepositorioSupabase } from "@/lib/db/supabase";
import { crearClienteInstagram } from "@/lib/instagram/client";
import type { Media } from "@/lib/instagram/tipos";
import { describirError } from "@/lib/motor/procesar-comentario";
import { tokenDeCuenta } from "@/lib/token";

export const COOKIE_CUENTA = "cuenta_panel";
/** Segundos que se reutiliza la lista de reels de Meta antes de volver a pedirla. */
export const CACHE_MEDIA_S = 300;

/** Cliente con service role. Solo después de requerirAdmin(). */
export function dbPanel() {
  const { url, serviceRoleKey } = configSupabase();
  return crearClienteSupabase(url, serviceRoleKey);
}

/**
 * Cuentas y la seleccionada (cookie). Sin cuentas → actual null.
 * cache(): el layout y la página comparten la misma consulta en cada petición.
 */
export const contextoPanel = cache(
  async (): Promise<{ db: ReturnType<typeof dbPanel>; cuentas: CuentaPanel[]; actual: CuentaPanel | null }> => {
    const db = dbPanel();
    const cuentas = await listarCuentas(db);
    const elegida = Number((await cookies()).get(COOKIE_CUENTA)?.value);
    const actual = cuentas.find((c) => c.id === elegida) ?? cuentas.find((c) => c.activa) ?? cuentas[0] ?? null;
    return { db, cuentas, actual };
  },
);

export const tagMedia = (cuentaId: number) => `media-cuenta-${cuentaId}`;

/** Pide la lista a Meta. Lanza si falla, para que unstable_cache no guarde el error. */
async function pedirMedia(cuentaId: number): Promise<Media[]> {
  const repo = crearRepositorioSupabase(dbPanel());
  const cuenta = await repo.obtenerCuentaPorId(cuentaId);
  if (!cuenta) throw new Error("Cuenta no encontrada");
  const clave = claveCifrado();
  const ig = configInstagram();
  const cliente = crearClienteInstagram({
    apiBaseUrl: ig.apiBaseUrl,
    apiVersion: ig.apiVersion,
    obtenerToken: async () => tokenDeCuenta(cuenta, clave),
  });
  return cliente.listarMedia({ igUserId: cuenta.ig_user_id, limite: 50 });
}

/**
 * Reels/publicaciones de la cuenta vía GET /{ig_user_id}/media. Nunca lanza: devuelve el error
 * para mostrarlo. La lista se guarda CACHE_MEDIA_S segundos entre peticiones (Meta es la llamada
 * más lenta del panel) y se comparte dentro de la misma petición; "Actualizar reels" la invalida.
 */
export const mediaDeCuenta = cache(async (cuentaId: number): Promise<{ media: Media[]; error: string | null }> => {
  try {
    const media = await unstable_cache(() => pedirMedia(cuentaId), ["media-cuenta", String(cuentaId)], {
      revalidate: CACHE_MEDIA_S,
      tags: [tagMedia(cuentaId)],
    })();
    return { media, error: null };
  } catch (error) {
    return { media: [], error: describirError(error) };
  }
});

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
