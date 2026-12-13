import { Suspense } from "react";
import { requerirAdmin } from "@/lib/auth";
import { listarReglas } from "@/lib/db/panel";
import { contextoPanel, recortar } from "@/lib/panel";
import { actualizarReels, alternarRegla, eliminarRegla } from "./acciones";
import { DescripcionReel, MiniaturaRegla } from "./reels";
import { BotonEnviar } from "../_cliente";
import { Aviso, EnlaceBoton, Esqueleto, Insignia, Tarjeta, Titulo, Vacio } from "../_ui";

const AVISOS: Record<string, string> = { guardada: "Regla guardada.", eliminada: "Regla eliminada." };

export default async function Reglas({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  await requerirAdmin();
  const [{ db, actual }, { ok }] = await Promise.all([contextoPanel(), searchParams]);
  if (!actual) return null;
  // Solo se espera a la base; las miniaturas de Meta llegan después (Suspense).
  const reglas = await listarReglas(db, actual.id);

  return (
    <>
      <Titulo accion={<EnlaceBoton href="/panel/reglas/nueva">Nueva regla</EnlaceBoton>}>Reglas</Titulo>
      {ok && <Aviso tono="verde">{AVISOS[ok] ?? "Listo."}</Aviso>}
      {reglas.length === 0 && <Vacio>Aún no hay reglas. Crea la primera.</Vacio>}
      <ul className="flex flex-col gap-3">
        {reglas.map((r) => (
          <li key={r.id}>
            <Tarjeta className="flex gap-3">
              <div className={r.activa ? "" : "opacity-50 grayscale"}>
                <Suspense fallback={<Esqueleto className="h-20 w-14 shrink-0" />}>
                  <MiniaturaRegla cuentaId={actual.id} reelId={r.reel_id} />
                </Suspense>
              </div>
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <Insignia tono="azul">{r.palabra_clave}</Insignia>
                  <Insignia tono={r.activa ? "verde" : "gris"}>{r.activa ? "Activa" : "Apagada"}</Insignia>
                  {r.respuesta_publica && <Insignia>+ respuesta pública</Insignia>}
                  {r.archivo_nombre && (
                    <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800">
                      <span aria-hidden>📎</span>
                      <span className="truncate">{r.archivo_nombre}</span>
                    </span>
                  )}
                </div>
                <p className={`text-sm ${r.activa ? "text-slate-700" : "text-slate-500"}`}>{recortar(r.mensaje, 120)}</p>
                <p className="mt-1 truncate text-xs text-slate-500">
                  <Suspense fallback={r.reel_id ? `Reel ${r.reel_id}` : "Todos los reels"}>
                    <DescripcionReel cuentaId={actual.id} reelId={r.reel_id} />
                  </Suspense>
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <EnlaceBoton href={`/panel/reglas/${r.id}`} variante="secundario" className="!py-1">
                    Editar
                  </EnlaceBoton>
                  <form action={alternarRegla}>
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="activa" value={r.activa ? "0" : "1"} />
                    <BotonEnviar variante="secundario" className="!py-1" pendiente={r.activa ? "Apagando…" : "Activando…"}>
                      {r.activa ? "Apagar" : "Activar"}
                    </BotonEnviar>
                  </form>
                  <form action={eliminarRegla} className="ml-auto">
                    <input type="hidden" name="id" value={r.id} />
                    <BotonEnviar
                      variante="peligro"
                      className="!py-1"
                      pendiente="Eliminando…"
                      confirmar={`¿Eliminar la regla "${r.palabra_clave}"? No se puede deshacer (el historial de envíos se conserva).`}
                    >
                      Eliminar
                    </BotonEnviar>
                  </form>
                </div>
              </div>
            </Tarjeta>
          </li>
        ))}
      </ul>
      <form action={actualizarReels} className="mt-6 flex flex-wrap items-center gap-3 text-xs text-slate-500">
        <span>La lista de reels de Instagram se actualiza cada 5 minutos.</span>
        <BotonEnviar variante="secundario" className="!px-2 !py-1 !text-xs" pendiente="Actualizando…">
          Actualizar reels ahora
        </BotonEnviar>
      </form>
    </>
  );
}
