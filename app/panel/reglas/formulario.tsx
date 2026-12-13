import { Suspense } from "react";
import { ACEPTAR_ARCHIVOS, MAX_BYTES_ARCHIVO, formatoTamano } from "@/lib/archivos";
import type { ReglaPanel } from "@/lib/db/panel";
import { guardarRegla } from "./acciones";
import { SelectorReel, SelectorReelCargando } from "./reels";
import { BotonEnviar, CampoArchivo } from "../_cliente";
import { Campo, EnlaceBoton, claseInput } from "../_ui";

export function FormularioRegla({ regla, cuentaId }: { regla?: ReglaPanel; cuentaId: number }) {
  const reelActual = regla?.reel_id ?? null;
  const archivoActual =
    regla?.archivo_token && regla.archivo_nombre
      ? { nombre: regla.archivo_nombre, tamano: formatoTamano(regla.archivo_tamano), url: `/archivo/${regla.archivo_token}` }
      : null;

  return (
    <form action={guardarRegla} className="flex flex-col gap-5">
      {regla && <input type="hidden" name="id" value={regla.id} />}

      <Campo etiqueta="Palabra clave" ayuda="Se compara sin mayúsculas ni acentos y como palabra completa.">
        <input name="palabra_clave" required defaultValue={regla?.palabra_clave} className={claseInput} placeholder="guia" />
      </Campo>

      <Campo
        etiqueta="Mensaje del DM"
        ayuda="Variables: {username}, {link} y {archivo} (link de descarga del archivo; si no la usas y hay archivo, se agrega al final). Máximo 1000 caracteres."
      >
        <textarea name="mensaje" required rows={4} maxLength={1000} defaultValue={regla?.mensaje} className={claseInput} />
      </Campo>

      <Campo etiqueta="Link (opcional)" ayuda="Reemplaza {link} en el mensaje.">
        <input name="link" type="url" defaultValue={regla?.link ?? ""} className={claseInput} placeholder="https://..." />
      </Campo>

      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">Archivo (opcional)</span>
        <CampoArchivo actual={archivoActual} aceptar={ACEPTAR_ARCHIVOS} maxBytes={MAX_BYTES_ARCHIVO} />
        <span className="text-xs text-slate-500">
          PDF, Excel, CSV, Word, PowerPoint, TXT, ZIP o imagen, hasta 4 MB. Se manda en el DM como link de descarga
          (Instagram no permite adjuntar estos archivos en la respuesta a un comentario). Para archivos más grandes, usa el campo Link.
        </span>
      </div>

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
        <Suspense fallback={<SelectorReelCargando />}>
          <SelectorReel cuentaId={cuentaId} reelActual={reelActual} />
        </Suspense>
      </fieldset>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="activa" defaultChecked={regla?.activa ?? true} className="h-4 w-4" />
        Regla activa
      </label>

      <div className="flex gap-2">
        <BotonEnviar pendiente="Guardando…">{regla ? "Guardar cambios" : "Crear regla"}</BotonEnviar>
        <EnlaceBoton href="/panel/reglas" variante="secundario">
          Cancelar
        </EnlaceBoton>
      </div>
    </form>
  );
}
