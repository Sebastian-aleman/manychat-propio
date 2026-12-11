import { cronSecret } from "@/lib/config";
import { obtenerDependencias } from "@/lib/dependencias";
import { describirError } from "@/lib/motor/procesar-comentario";
import { renovarToken } from "@/lib/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Renueva el token long-lived de Instagram. Lo llama Vercel Cron (ver vercel.json),
 * que envía "Authorization: Bearer $CRON_SECRET".
 */
export async function GET(req: Request): Promise<Response> {
  const secreto = cronSecret();
  if (!secreto || req.headers.get("authorization") !== `Bearer ${secreto}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  try {
    const { repo, cliente, tokenEntorno } = obtenerDependencias();
    const { expiraEn } = await renovarToken(repo, cliente, tokenEntorno);
    return Response.json({ ok: true, expira_en: expiraEn?.toISOString() ?? null });
  } catch (error) {
    console.error("[cron] no se pudo renovar el token", describirError(error));
    return Response.json({ ok: false, error: describirError(error) }, { status: 500 });
  }
}
