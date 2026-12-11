"use server";

import { redirect } from "next/navigation";
import { esAdmin } from "@/lib/auth";
import { appUrl } from "@/lib/config";
import { clienteAuth } from "@/lib/supabase/servidor";

/** Manda el magic link SOLO si el correo es ADMIN_EMAIL. La respuesta es la misma en ambos casos. */
export async function enviarEnlace(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (esAdmin(email)) {
    const base = appUrl();
    if (!base) redirect("/login?error=config");
    const supabase = await clienteAuth();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${base}/auth/callback`, shouldCreateUser: true },
    });
    if (error) {
      console.error("[login] signInWithOtp", error.message);
      redirect("/login?error=envio");
    }
  } else {
    console.warn("[login] intento con un correo no autorizado");
  }
  redirect("/login?enviado=1");
}
