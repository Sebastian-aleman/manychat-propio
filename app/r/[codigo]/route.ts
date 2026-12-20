import { redirigir } from "./redirigir";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Link rastreable de una regla (va en {link}): cuenta el clic y redirige al link real. */
export async function GET(req: Request, { params }: { params: Promise<{ codigo: string }> }): Promise<Response> {
  return redirigir(req, (await params).codigo, "link");
}
