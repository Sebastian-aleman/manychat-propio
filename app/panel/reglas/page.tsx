import { Suspense } from "react";
import { requerirAdmin } from "@/lib/auth";
import { type ReglaPanel, listarReglas } from "@/lib/db/panel";
import { contextoPanel, recortar } from "@/lib/panel";
import { variantesPublicas } from "@/lib/motor/plantilla";
import { clavesDe, disparadoresDe } from "@/lib/motor/reglas";
import { revisarChoques, revisarContenido } from "@/lib/validar-regla";
import { actualizarReels, alternarRegla, eliminarRegla } from "./acciones";
import { DescripcionReel, MiniaturaRegla } from "./reels";
import { BotonEnviar } from "../_cliente";
import { Aviso, EnlaceBoton, Esqueleto, Insignia, Tarjeta, Titulo, Vacio } from "../_ui";

const NOMBRE_DISPARADOR: Record<string, string> = { dm: "por DM", historia_respuesta: "resp. a historia", historia_mencion: "mención" };

const AVISOS: Record<string, string> = { guardada: "Regla guardada.", eliminada: "Regla eliminada." };

export default async function Reglas({ searchParams }: { searchParams: Promise<{ ok?: string; aviso?: string; error?: string }> }) {
  await requerirAdmin();
  const [{ db, actual }, { ok, aviso, error }] = await Promise.all([contextoPanel(), searchParams]);
  if (!actual) return null;
  // Solo se espera a la base; las miniaturas de Meta llegan después (Suspense).
  const reglas = await listarReglas(db, actual.id);

  return (
    <>
      <Titulo
        accion={
          <div className="flex gap-2">
            <EnlaceBoton href="/panel/reglas/probar" variante="secundario">
              Modo prueba
            </EnlaceBoton>
            <EnlaceBoton href="/panel/reglas/nueva">Nueva regla</EnlaceBoton>
          </div>
        }
      >
        Reglas
      </Titulo>
      {ok && <Aviso tono="verde">{AVISOS[ok] ?? "Listo."}</Aviso>}
      {aviso && <Aviso tono="ambar">{aviso}</Aviso>}
      {error && <Aviso>{error}</Aviso>}
      {reglas.length === 0 && <Vacio>Aún no hay reglas. Crea la primera.</Vacio>}
      <ul className="flex flex-col gap-3">
        {reglas.map((r) => (
          <TarjetaRegla key={r.id} regla={r} reglas={reglas} cuentaId={actual.id} />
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

function TarjetaRegla({ regla: r, reglas, cuentaId }: { regla: ReglaPanel; reglas: ReglaPanel[]; cuentaId: number }) {
  // Reglas guardadas antes de estas validaciones (o que chocan con otra): se marcan para revisarlas.
  const problemas = [...revisarContenido({ ...r, tieneArchivo: Boolean(r.archivo_token) }), ...revisarChoques(r, reglas)];
  const hayError = problemas.some((p) => p.nivel === "error");
  return (
    <li>
      <Tarjeta className="flex gap-3">
        <div className={r.activa ? "" : "opacity-50 grayscale"}>
          <Suspense fallback={<Esqueleto className="h-20 w-14 shrink-0" />}>
            <MiniaturaRegla cuentaId={cuentaId} reelId={r.reel_id} />
          </Suspense>
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            {(disparadoresDe(r).length === 1 && disparadoresDe(r)[0] === "historia_mencion" ? [] : clavesDe(r)).map((c) => (
              <Insignia key={c} tono="azul">
                {c}
              </Insignia>
            ))}
            <Insignia tono={r.activa ? "verde" : "gris"}>{r.activa ? "Activa" : "Apagada"}</Insignia>
            {variantesPublicas(r).length > 0 && (
              <Insignia>+ respuesta pública{variantesPublicas(r).length > 1 ? ` (${variantesPublicas(r).length} variantes)` : ""}</Insignia>
            )}
            {disparadoresDe(r)
              .filter((d) => d !== "comentario")
              .map((d) => (
                <Insignia key={d}>{NOMBRE_DISPARADOR[d]}</Insignia>
              ))}
            {!disparadoresDe(r).includes("comentario") && <Insignia tono="gris">sin comentarios</Insignia>}
            {r.con_boton && <Insignia>botón{r.pedir_seguir ? " + seguir" : ""}</Insignia>}
            {r.codigo && <Insignia tono="gris">/r/{r.codigo}</Insignia>}
            {r.no_repetir === false && <Insignia tono="ambar">repite</Insignia>}
            {problemas.length > 0 && <Insignia tono={hayError ? "rojo" : "ambar"}>{hayError ? "⚠ Revisar" : "Aviso"}</Insignia>}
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
              <DescripcionReel cuentaId={cuentaId} reelId={r.reel_id} />
            </Suspense>
          </p>
          {problemas.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1 text-xs">
              {problemas.map((p, i) => (
                <li key={i} className={p.nivel === "error" ? "text-red-700" : "text-amber-700"}>
                  {p.texto}
                </li>
              ))}
            </ul>
          )}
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
  );
}
