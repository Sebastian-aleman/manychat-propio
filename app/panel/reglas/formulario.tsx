import type { Regla } from "@/lib/db/tipos";
import type { Media } from "@/lib/instagram/tipos";
import { recortar } from "@/lib/panel";
import { guardarRegla } from "./acciones";
import { Aviso, Boton, Campo, EnlaceBoton, claseInput } from "../_ui";

export function FormularioRegla({ regla, media, errorMedia }: { regla?: Regla; media: Media[]; errorMedia: string | null }) {
  const reelActual = regla?.reel_id ?? null;
  const reelDesconocido = reelActual !== null && !media.some((m) => m.id === reelActual);

  return (
    <form action={guardarRegla} className="flex flex-col gap-5">
      {regla && <input type="hidden" name="id" value={regla.id} />}

      <Campo etiqueta="Palabra clave" ayuda="Se compara sin mayúsculas ni acentos y como palabra completa.">
        <input name="palabra_clave" required defaultValue={regla?.palabra_clave} className={claseInput} placeholder="guia" />
      </Campo>

      <Campo etiqueta="Mensaje del DM" ayuda="Variables: {username} y {link}. Máximo 1000 caracteres.">
        <textarea name="mensaje" required rows={4} maxLength={1000} defaultValue={regla?.mensaje} className={claseInput} />
      </Campo>

      <Campo etiqueta="Link (opcional)" ayuda="Reemplaza {link} en el mensaje.">
        <input name="link" type="url" defaultValue={regla?.link ?? ""} className={claseInput} placeholder="https://..." />
      </Campo>

      <Campo etiqueta="Respuesta pública (opcional)" ayuda="Se publica como respuesta al comentario si el DM salió. Admite {username}.">
        <input name="respuesta_publica" defaultValue={regla?.respuesta_publica ?? ""} className={claseInput} placeholder="¡Te lo mandé por DM!" />
      </Campo>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Reel</legend>
        <label className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 has-[:checked]:border-slate-900">
          <input type="radio" name="reel_id" value="global" defaultChecked={reelActual === null} />
          <span className="text-sm">
            <strong>Global</strong> — aplica a todos los reels y publicaciones
          </span>
        </label>
        {reelDesconocido && (
          <label className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 has-[:checked]:border-slate-900">
            <input type="radio" name="reel_id" value={reelActual!} defaultChecked />
            <span className="text-sm">Reel actual: {reelActual}</span>
          </label>
        )}
        {errorMedia && <Aviso tono="ambar">No se pudo cargar la lista de reels: {errorMedia}</Aviso>}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {media.map((m) => (
            <label key={m.id} className="flex cursor-pointer flex-col gap-1 rounded-lg border border-slate-200 bg-white p-2 has-[:checked]:border-slate-900 has-[:checked]:ring-2 has-[:checked]:ring-slate-900">
              <input type="radio" name="reel_id" value={m.id} defaultChecked={m.id === reelActual} className="sr-only" />
              {m.miniatura ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={m.miniatura} alt="" loading="lazy" className="aspect-[9/16] w-full rounded-md bg-slate-100 object-cover" />
              ) : (
                <div className="flex aspect-[9/16] w-full items-center justify-center rounded-md bg-slate-100 text-xs text-slate-500">Sin miniatura</div>
              )}
              <span className="text-xs text-slate-500">{m.media_product_type === "REELS" ? "Reel" : m.media_type === "VIDEO" ? "Video" : "Publicación"}</span>
              <span className="text-xs leading-snug">{recortar(m.caption, 60) || "Sin caption"}</span>
            </label>
          ))}
        </div>
        <Campo etiqueta="…o pega el ID del reel" ayuda="Solo si no aparece arriba. Tiene prioridad sobre la selección.">
          <input name="reel_id_manual" className={claseInput} inputMode="numeric" />
        </Campo>
      </fieldset>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="activa" defaultChecked={regla?.activa ?? true} className="h-4 w-4" />
        Regla activa
      </label>

      <div className="flex gap-2">
        <Boton>{regla ? "Guardar cambios" : "Crear regla"}</Boton>
        <EnlaceBoton href="/panel/reglas" variante="secundario">
          Cancelar
        </EnlaceBoton>
      </div>
    </form>
  );
}
