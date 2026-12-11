import { cronAutorizado } from "@/lib/cron";
import { obtenerContexto } from "@/lib/dependencias";
import { describirError } from "@/lib/motor/procesar-comentario";
import { renovarTokens } from "@/lib/tareas/renovar-tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Renueva el token long-lived de cada cuenta activa. Lo llama Vercel Cron (ver vercel.json). */
export async function GET(req: Request): Promise<Response> {
  if (!cronAutorizado(req)) return new Response("Unauthorized", { status: 401 });
  try {
    const resultados = await renovarTokens(obtenerContexto());
    const ok = resultados.every((r) => r.ok);
    return Response.json({ ok, cuentas: resultados }, { status: ok ? 200 : 500 });
  } catch (error) {
    console.error("[cron] refrescar-token", describirError(error));
    return Response.json({ ok: false, error: describirError(error) }, { status: 500 });
  }
}
