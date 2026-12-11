import { NextResponse } from "next/server";
import { esAdmin } from "@/lib/auth";
import { clienteAuth } from "@/lib/supabase/servidor";

/** Destino del magic link: canjea el código por la sesión y deja pasar solo al admin. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL("/login?error=enlace", url));

  const supabase = await clienteAuth();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) return NextResponse.redirect(new URL("/login?error=enlace", url));

  if (!esAdmin(data.user.email)) {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL("/login?error=acceso", url));
  }
  return NextResponse.redirect(new URL("/panel", url));
}
