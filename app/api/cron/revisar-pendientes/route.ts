import { cronAutorizado } from "@/lib/cron";
import { obtenerContexto } from "@/lib/dependencias";
import { describirError } from "@/lib/motor/procesar-comentario";
import { revisarPendientes } from "@/lib/tareas/revisar-pendientes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Reprocesa comentarios atorados en "pendiente". Lo llama n8n cada 15 min con
 * "Authorization: Bearer $CRON_SECRET". No hay Vercel Cron en el proyecto.
 */
export async function GET(req: Request): Promise<Response> {
  if (!cronAutorizado(req)) return new Response("Unauthorized", { status: 401 });
  try {
    const resultados = await revisarPendientes(obtenerContexto());
    return Response.json({ ok: true, revisados: resultados.length, resultados });
  } catch (error) {
    console.error("[cron] revisar-pendientes", describirError(error));
    return Response.json({ ok: false, error: describirError(error) }, { status: 500 });
  }
}
