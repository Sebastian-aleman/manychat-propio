import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { claveCifrado, configInstagram, configLoginMeta } from "@/lib/config";
import { COOKIE_ESTADO_LOGIN, dbCuentasSupabase, estadoValido, guardarCuentasConectadas } from "@/lib/conectar-cuentas";
import { crearClienteOAuth } from "@/lib/instagram/client";
import { describirError } from "@/lib/motor/procesar-comentario";
import { dbPanel } from "@/lib/panel";

export const dynamic = "force-dynamic";

const conError = (mensaje: string) => `/panel/cuentas?error=${encodeURIComponent(mensaje)}`;

/** Meta vuelve aquí después del login con ?code=…&state=… (o ?error=…). */
export async function GET(req: Request): Promise<Response> {
  await requerirAdmin();
  const params = new URL(req.url).searchParams;
  const almacen = await cookies();
  const guardado = almacen.get(COOKIE_ESTADO_LOGIN)?.value;
  almacen.delete({ name: COOKIE_ESTADO_LOGIN, path: "/api/meta" });

  if (params.get("error")) redirect(conError(`Meta canceló el login: ${params.get("error_description") ?? params.get("error")}`));
  if (!estadoValido(params.get("state"), guardado)) redirect(conError("El login expiró o no es válido. Vuelve a intentarlo."));
  const code = params.get("code");
  const login = configLoginMeta();
  if (!code || !login) redirect(conError("Falta la configuración del login de Meta."));

  let destino: string;
  try {
    const ig = configInstagram();
    const oauth = crearClienteOAuth({ apiBaseUrl: ig.apiBaseUrl, apiVersion: ig.apiVersion, appId: login.appId, appSecret: login.appSecret });
    const token = await oauth.canjearCodigo(code, login.redirectUri);
    const cuentas = await oauth.cuentasDeInstagram(token);
    if (!cuentas.length) {
      destino = conError(
        "Meta no devolvió ninguna cuenta de Instagram profesional. Revisa que la cuenta esté vinculada a una página de Facebook que administras y que le diste acceso en el login.",
      );
    } else {
      const r = await guardarCuentasConectadas(dbCuentasSupabase(dbPanel()), claveCifrado(), cuentas, new Date());
      const partes = [r.creadas.length && `nuevas: ${r.creadas.join(", ")}`, r.actualizadas.length && `actualizadas: ${r.actualizadas.join(", ")}`];
      destino = `/panel/cuentas?ok=${encodeURIComponent(`Cuentas conectadas (${partes.filter(Boolean).join("; ")}).`)}`;
    }
  } catch (error) {
    console.error("[login meta]", describirError(error));
    destino = conError(`No se pudo conectar: ${describirError(error)}`);
  }
  redirect(destino);
}
