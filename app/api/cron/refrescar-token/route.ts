import { cronAutorizado } from "@/lib/cron";
import { obtenerContexto } from "@/lib/dependencias";
import { describirError } from "@/lib/motor/procesar-comentario";
import { revisarTokens } from "@/lib/tareas/revisar-tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Revisa el vencimiento de los tokens y alerta si alguno vence pronto (no renueva: ver DECISIONES 61). */
export async function GET(req: Request): Promise<Response> {
  if (!cronAutorizado(req)) return new Response("Unauthorized", { status: 401 });
  try {
    const cuentas = await revisarTokens(obtenerContexto());
    return Response.json({ ok: true, cuentas });
  } catch (error) {
    console.error("[cron] refrescar-token", describirError(error));
    return Response.json({ ok: false, error: describirError(error) }, { status: 500 });
  }
}
