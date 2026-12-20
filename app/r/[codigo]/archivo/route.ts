import { redirigir } from "../redirigir";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Archivo de una regla (va en {archivo}): cuenta el clic y redirige a la URL firmada (60 s). */
export async function GET(req: Request, { params }: { params: Promise<{ codigo: string }> }): Promise<Response> {
  return redirigir(req, (await params).codigo, "archivo");
}
