import { requerirAdmin } from "@/lib/auth";
import { armarCsv } from "@/lib/csv";
import { MAX_CONTACTOS_CSV, listarContactos, listarReglas } from "@/lib/db/panel";
import { clavesDe } from "@/lib/motor/reglas";
import { contextoPanel } from "@/lib/panel";

/** Descarga los contactos de la cuenta seleccionada (con los mismos filtros de la página). */
export async function GET(request: Request): Promise<Response> {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  if (!actual) return new Response("Sin cuenta", { status: 404 });
  const url = new URL(request.url);
  const [contactos, reglas] = await Promise.all([
    listarContactos(db, actual.id, {
      buscar: url.searchParams.get("q"),
      soloConEmail: url.searchParams.get("email") === "1",
      limite: MAX_CONTACTOS_CSV,
    }),
    listarReglas(db, actual.id),
  ]);
  const regla = (id: number | null) => {
    const r = reglas.find((x) => x.id === id);
    return r ? clavesDe(r).join(" / ") : "";
  };
  const csv = armarCsv(
    ["usuario", "cuenta", "origen", "regla", "reel", "correo", "primer_contacto", "ultimo_contacto", "ig_user_id"],
    contactos.map((c) => [
      c.username ? `@${c.username}` : "",
      actual.username ? `@${actual.username}` : actual.nombre,
      c.origen,
      regla(c.regla_id),
      c.media_id,
      c.email,
      c.primer_contacto_en,
      c.ultimo_contacto_en,
      c.ig_user_id,
    ]),
  );
  const fecha = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="contactos-${actual.id}-${fecha}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
