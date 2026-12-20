import { requerirAdmin } from "@/lib/auth";
import { listarContactos, listarReglas } from "@/lib/db/panel";
import { clavesDe } from "@/lib/motor/reglas";
import { contextoPanel, fechaCorta } from "@/lib/panel";
import { Boton, Insignia, Titulo, Vacio, claseBoton, claseInput } from "../_ui";

const ORIGEN = { comentario: "Comentario", dm: "DM", historia: "Historia" } as const;

export default async function Contactos({ searchParams }: { searchParams: Promise<{ q?: string; email?: string }> }) {
  await requerirAdmin();
  const [{ db, actual }, p] = await Promise.all([contextoPanel(), searchParams]);
  if (!actual) return null;
  const filtro = { buscar: p.q ?? null, soloConEmail: p.email === "1" };
  const [contactos, reglas] = await Promise.all([listarContactos(db, actual.id, filtro), listarReglas(db, actual.id)]);
  const regla = (id: number | null) => reglas.find((x) => x.id === id);
  const csv = `/panel/contactos/csv?${new URLSearchParams({ ...(p.q ? { q: p.q } : {}), ...(filtro.soloConEmail ? { email: "1" } : {}) })}`;

  return (
    <>
      <Titulo
        accion={
          <a href={csv} className={claseBoton("secundario")} download>
            Exportar CSV
          </a>
        }
      >
        Contactos
      </Titulo>
      <p className="mb-4 text-sm text-slate-600">
        Personas que recibieron un DM de una regla o te escribieron. Si alguien manda su correo por DM, se guarda aquí.
      </p>
      <form method="get" className="mb-4 flex flex-wrap items-center gap-2">
        <input name="q" defaultValue={p.q ?? ""} placeholder="Buscar @usuario o correo" className={`${claseInput} max-w-xs`} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="email" value="1" defaultChecked={filtro.soloConEmail} className="h-4 w-4" />
          Solo con correo
        </label>
        <Boton type="submit" variante="secundario">
          Filtrar
        </Boton>
      </form>

      {contactos.length === 0 ? (
        <Vacio>{p.q || filtro.soloConEmail ? "Ningún contacto coincide." : "Aún no hay contactos."}</Vacio>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2 font-medium">Usuario</th>
                <th className="px-3 py-2 font-medium">Origen</th>
                <th className="px-3 py-2 font-medium">Correo</th>
                <th className="px-3 py-2 font-medium">Primer contacto</th>
                <th className="px-3 py-2 font-medium">Último</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {contactos.map((c) => {
                const r = regla(c.regla_id);
                return (
                  <tr key={c.id}>
                    <td className="px-3 py-2">
                      <span className="font-medium">{c.username ? `@${c.username}` : c.ig_user_id}</span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1">
                        <Insignia>{ORIGEN[c.origen]}</Insignia>
                        {r && <span className="truncate text-xs text-slate-500">{clavesDe(r).join(", ")}</span>}
                        {c.media_id && <span className="text-xs text-slate-400">reel {c.media_id}</span>}
                      </div>
                    </td>
                    <td className="px-3 py-2">{c.email ?? <span className="text-slate-400">—</span>}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{fechaCorta(c.primer_contacto_en)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{fechaCorta(c.ultimo_contacto_en)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {contactos.length >= 200 && <p className="mt-2 text-xs text-slate-500">Se muestran los 200 más recientes. El CSV trae todos.</p>}
    </>
  );
}
