import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { configInstagram, configLoginMeta } from "@/lib/config";
import { COOKIE_ESTADO_LOGIN, nuevoEstado } from "@/lib/conectar-cuentas";
import { urlLoginFacebook } from "@/lib/instagram/client";

export const dynamic = "force-dynamic";

/** Botón "Conectar con Facebook" del panel: manda al diálogo de login de Meta. */
export async function GET(): Promise<Response> {
  await requerirAdmin();
  const login = configLoginMeta();
  if (!login) {
    redirect(`/panel/cuentas?error=${encodeURIComponent("Faltan META_APP_ID, IG_APP_SECRET o APP_URL para conectar cuentas.")}`);
  }
  const estado = nuevoEstado();
  (await cookies()).set(COOKIE_ESTADO_LOGIN, estado, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/meta",
    maxAge: 600,
  });
  redirect(
    urlLoginFacebook({
      apiVersion: configInstagram().apiVersion,
      appId: login.appId,
      redirectUri: login.redirectUri,
      state: estado,
      configId: login.configId,
    }),
  );
}
