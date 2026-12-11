import Link from "next/link";
import { requerirAdmin } from "@/lib/auth";
import { listarReglas } from "@/lib/db/panel";
import { contextoPanel, mediaDeCuenta, recortar } from "@/lib/panel";
import { alternarRegla } from "./acciones";
import { Aviso, Boton, EnlaceBoton, Insignia, Tarjeta, Titulo, Vacio } from "../_ui";

export default async function Reglas({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  if (!actual) return null;
  const [reglas, { media }, { ok }] = await Promise.all([listarReglas(db, actual.id), mediaDeCuenta(actual.id), searchParams]);
  const porId = new Map(media.map((m) => [m.id, m]));

  return (
    <>
      <Titulo accion={<EnlaceBoton href="/panel/reglas/nueva">Nueva regla</EnlaceBoton>}>Reglas</Titulo>
      {ok && <Aviso tono="verde">Regla guardada.</Aviso>}
      {reglas.length === 0 && <Vacio>Aún no hay reglas. Crea la primera.</Vacio>}
      <ul className="flex flex-col gap-3">
        {reglas.map((r) => {
          const m = r.reel_id ? porId.get(r.reel_id) : undefined;
          return (
            <li key={r.id}>
              <Tarjeta className={`flex gap-3 ${r.activa ? "" : "opacity-60"}`}>
                {m?.miniatura ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.miniatura} alt="" className="h-20 w-14 shrink-0 rounded-md bg-slate-100 object-cover" />
                ) : (
                  <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[10px] text-slate-500">
                    {r.reel_id ? "Reel" : "Global"}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <Insignia tono="azul">{r.palabra_clave}</Insignia>
                    <Insignia tono={r.activa ? "verde" : "gris"}>{r.activa ? "Activa" : "Apagada"}</Insignia>
                    {r.respuesta_publica && <Insignia>+ respuesta pública</Insignia>}
                  </div>
                  <p className="text-sm text-slate-700">{recortar(r.mensaje, 120)}</p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {r.reel_id ? recortar(m?.caption, 60) || `Reel ${r.reel_id}` : "Todos los reels"}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <EnlaceBoton href={`/panel/reglas/${r.id}`} variante="secundario" className="!py-1">
                      Editar
                    </EnlaceBoton>
                    <form action={alternarRegla}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="activa" value={r.activa ? "0" : "1"} />
                      <Boton variante={r.activa ? "peligro" : "secundario"} className="!py-1">
                        {r.activa ? "Apagar" : "Activar"}
                      </Boton>
                    </form>
                  </div>
                </div>
              </Tarjeta>
            </li>
          );
        })}
      </ul>
      <p className="mt-6 text-xs text-slate-500">
        <Link href="/panel/envios" className="underline">
          Ver envíos
        </Link>
      </p>
    </>
  );
}
