import { cache } from "react";
import { redirect } from "next/navigation";
import { adminEmail } from "@/lib/config";
import { clienteAuth } from "@/lib/supabase/servidor";

/** ¿Este correo puede entrar al panel? Solo ADMIN_EMAIL (sin distinguir mayúsculas). */
export function esAdmin(email: string | null | undefined, admin: string | undefined = adminEmail()): boolean {
  return Boolean(email && admin && email.trim().toLowerCase() === admin.trim().toLowerCase());
}

/**
 * Correo de la sesión, verificado. getClaims() valida la firma del JWT localmente (con las claves
 * públicas del proyecto, que se cachean) en vez de preguntar al servidor de Auth en cada llamada
 * como getUser(). Si el proyecto firma con secreto simétrico, Supabase hace la consulta igual.
 * cache(): el layout, la página y la acción comparten una sola verificación por petición.
 */
const emailDeSesion = cache(async (): Promise<string | null> => {
  const supabase = await clienteAuth();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) return null;
  return typeof data.claims.email === "string" ? data.claims.email : null;
});

/**
 * Exige sesión del admin. Usar al inicio de CADA página y Server Action del panel
 * (las Server Actions son endpoints POST públicos: no basta con el layout).
 */
export async function requerirAdmin(): Promise<{ email: string }> {
  const email = await emailDeSesion();
  if (!email || !esAdmin(email)) redirect("/login");
  return { email };
}
