import { almacenSupabase, descargaPorToken } from "@/lib/archivos";
import { configSupabase } from "@/lib/config";
import { crearClienteSupabase } from "@/lib/db/supabase";
import { describirError } from "@/lib/motor/procesar-comentario";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function pagina(status: number, texto: string): Response {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Archivo</title></head><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100dvh;margin:0;padding:16px;background:#f8fafc;color:#0f172a"><p>${texto}</p></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

/**
 * Link de descarga que va en los DMs: /archivo/<token> → URL firmada de Supabase Storage (60 s).
 * Público a propósito (lo abre quien recibió el DM). Si se quitó el archivo o se borró la regla: 404.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  try {
    const { url, serviceRoleKey } = configSupabase();
    const db = crearClienteSupabase(url, serviceRoleKey);
    const destino = await descargaPorToken(db, almacenSupabase(db), token);
    if (!destino) return pagina(404, "Este archivo ya no está disponible.");
    return new Response(null, { status: 302, headers: { location: destino, "cache-control": "no-store" } });
  } catch (error) {
    console.error("[archivo]", token, describirError(error));
    return pagina(500, "No se pudo abrir el archivo. Intenta de nuevo en un momento.");
  }
}
