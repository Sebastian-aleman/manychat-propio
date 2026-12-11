import { redirect } from "next/navigation";
import { adminEmail } from "@/lib/config";
import { clienteAuth } from "@/lib/supabase/servidor";

/** ¿Este correo puede entrar al panel? Solo ADMIN_EMAIL (sin distinguir mayúsculas). */
export function esAdmin(email: string | null | undefined, admin: string | undefined = adminEmail()): boolean {
  return Boolean(email && admin && email.trim().toLowerCase() === admin.trim().toLowerCase());
}

/**
 * Exige sesión del admin. Usar al inicio de CADA página y Server Action del panel
 * (las Server Actions son endpoints POST públicos: no basta con el layout).
 */
export async function requerirAdmin(): Promise<{ email: string }> {
  const supabase = await clienteAuth();
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email;
  if (!email || !esAdmin(email)) redirect("/login");
  return { email };
}
