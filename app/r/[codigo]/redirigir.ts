import { almacenSupabase, descargaPorToken } from "@/lib/archivos";
import { configSupabase } from "@/lib/config";
import { crearClienteSupabase } from "@/lib/db/supabase";
import { destinoSeguro, esRobot, reglaPorCodigo, registrarClic } from "@/lib/links";
import { describirError } from "@/lib/motor/procesar-comentario";

function pagina(status: number, texto: string): Response {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Link</title></head><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100dvh;margin:0;padding:16px;background:#f8fafc;color:#0f172a"><p>${texto}</p></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

/** /r/<codigo> (link) y /r/<codigo>/archivo: cuenta el clic y redirige al destino real. */
export async function redirigir(req: Request, codigo: string, tipo: "link" | "archivo"): Promise<Response> {
  try {
    const { url, serviceRoleKey } = configSupabase();
    const db = crearClienteSupabase(url, serviceRoleKey);
    const regla = await reglaPorCodigo(db, codigo);
    if (!regla) return pagina(404, "Este link ya no existe.");
    const destino =
      tipo === "link"
        ? destinoSeguro(regla.link)
        : regla.archivo_token
          ? await descargaPorToken(db, almacenSupabase(db), regla.archivo_token)
          : null;
    if (!destino) return pagina(404, tipo === "archivo" ? "Este archivo ya no está disponible." : "Este link ya no está disponible.");
    if (!esRobot(req.headers.get("user-agent"))) await registrarClic(db, regla, codigo, tipo);
    return new Response(null, { status: 302, headers: { location: destino, "cache-control": "no-store" } });
  } catch (error) {
    console.error("[r]", codigo, describirError(error));
    return pagina(500, "No se pudo abrir el link. Intenta de nuevo en un momento.");
  }
}
