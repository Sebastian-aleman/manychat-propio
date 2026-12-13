import { tipoMedia } from "@/lib/instagram/client";
import { mediaDeCuenta, recortar } from "@/lib/panel";
import { Aviso, Campo, Esqueleto, claseInput } from "../_ui";

/** Miniatura de la regla. Va dentro de <Suspense>: la lista de reglas no espera a Meta. */
export async function MiniaturaRegla({ cuentaId, reelId }: { cuentaId: number; reelId: string | null }) {
  const m = reelId ? (await mediaDeCuenta(cuentaId)).media.find((x) => x.id === reelId) : undefined;
  if (m?.miniatura) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={m.miniatura} alt="" width={56} height={80} decoding="async" className="h-20 w-14 shrink-0 rounded-md bg-slate-100 object-cover" />;
  }
  return (
    <div className="flex h-20 w-14 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[10px] text-slate-500">
      {reelId ? "Reel" : "Global"}
    </div>
  );
}

export async function DescripcionReel({ cuentaId, reelId }: { cuentaId: number; reelId: string | null }) {
  if (!reelId) return <>Todos los reels</>;
  const m = (await mediaDeCuenta(cuentaId)).media.find((x) => x.id === reelId);
  return <>{recortar(m?.caption, 60) || `Reel ${reelId}`}</>;
}

/** Selector de reel del formulario. Va dentro de <Suspense> para que el formulario aparezca al instante. */
export async function SelectorReel({ cuentaId, reelActual }: { cuentaId: number; reelActual: string | null }) {
  const { media, error } = await mediaDeCuenta(cuentaId);
  const reelDesconocido = reelActual !== null && !media.some((m) => m.id === reelActual);
  return (
    <>
      {reelDesconocido && (
        <label className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 has-[:checked]:border-slate-900">
          <input type="radio" name="reel_id" value={reelActual!} defaultChecked />
          <span className="text-sm">Reel actual: {reelActual}</span>
        </label>
      )}
      {error && <Aviso tono="ambar">No se pudo cargar la lista de reels: {error}</Aviso>}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {media.map((m) => (
          <label
            key={m.id}
            className="flex cursor-pointer flex-col gap-1 rounded-lg border border-slate-200 bg-white p-2 transition-shadow hover:border-slate-400 has-[:checked]:border-slate-900 has-[:checked]:ring-2 has-[:checked]:ring-slate-900 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-sky-500"
          >
            <input type="radio" name="reel_id" value={m.id} defaultChecked={m.id === reelActual} className="sr-only" />
            {m.miniatura ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={m.miniatura} alt="" loading="lazy" decoding="async" width={108} height={192} className="aspect-[9/16] w-full rounded-md bg-slate-100 object-cover" />
            ) : (
              <div className="flex aspect-[9/16] w-full items-center justify-center rounded-md bg-slate-100 text-xs text-slate-500">Sin miniatura</div>
            )}
            <span className="text-xs text-slate-500">{tipoMedia(m.media_type)}</span>
            <span className="text-xs leading-snug">{recortar(m.caption, 60) || "Sin caption"}</span>
          </label>
        ))}
      </div>
      <Campo etiqueta="…o pega el ID del reel" ayuda="Solo si no aparece arriba. Tiene prioridad sobre la selección.">
        <input name="reel_id_manual" className={claseInput} inputMode="numeric" />
      </Campo>
    </>
  );
}

export function SelectorReelCargando() {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" role="status" aria-label="Cargando reels">
      {Array.from({ length: 5 }, (_, i) => (
        <Esqueleto key={i} className="aspect-[9/16] w-full rounded-lg" />
      ))}
    </div>
  );
}
