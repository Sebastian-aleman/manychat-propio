import { Suspense } from "react";
import { ACEPTAR_ARCHIVOS, MAX_BYTES_ARCHIVO, formatoTamano } from "@/lib/archivos";
import type { ReglaPanel } from "@/lib/db/panel";
import { urlBasePublica } from "@/lib/config";
import { DISPARADORES } from "@/lib/formulario-regla";
import { BOTON_POR_DEFECTO, MAX_TEXTO_BOTON, MENSAJE_BOTON_POR_DEFECTO, variantesPublicas } from "@/lib/motor/plantilla";
import { clavesDe, disparadoresDe } from "@/lib/motor/reglas";
import { guardarRegla } from "./acciones";
import { SelectorReel, SelectorReelCargando } from "./reels";
import { RevisionRegla } from "./revision";
import { VistaPreviaDm } from "./vista-previa";
import { BotonEnviar, CampoArchivo } from "../_cliente";
import { Campo, EnlaceBoton, claseInput } from "../_ui";

const claseCampo = `${claseInput} aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50/40`;

export function FormularioRegla({
  regla,
  cuentaId,
  otras,
}: {
  regla?: ReglaPanel;
  cuentaId: number;
  /** Las demás reglas de la cuenta, para avisar de choques de palabra clave. */
  otras: ReglaPanel[];
}) {
  const reelActual = regla?.reel_id ?? null;
  const archivoActual =
    regla?.archivo_token && regla.archivo_nombre
      ? { nombre: regla.archivo_nombre, tamano: formatoTamano(regla.archivo_tamano), url: `/archivo/${regla.archivo_token}` }
      : null;
  const disparadores = regla ? disparadoresDe(regla) : ["comentario"];
  const urlBase = urlBasePublica();

  return (
    <form action={guardarRegla} className="flex flex-col gap-5">
      {regla && <input type="hidden" name="id" value={regla.id} />}

      <Campo
        etiqueta="Palabras clave"
        ayuda='Separa los sinónimos con comas (p. ej. "pie, pay, receta"). Se ignoran mayúsculas, acentos, signos, emojis y letras estiradas ("PIEE!!" = "pie"), y se detectan dentro de una frase. No puede haber dos reglas activas con la misma palabra en el mismo reel.'
      >
        <input
          name="palabra_clave"
          required
          defaultValue={regla ? clavesDe(regla).join(", ") : ""}
          className={claseCampo}
          placeholder="guia, guía gratis, pdf"
        />
      </Campo>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">¿Cuándo se dispara?</legend>
        <input type="hidden" name="disparadores_en_form" value="1" />
        {DISPARADORES.map((d) => (
          <label key={d.valor} className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="disparadores" value={d.valor} defaultChecked={disparadores.includes(d.valor)} className="mt-0.5 h-4 w-4" />
            <span>
              {d.nombre}
              <span className="block text-xs text-slate-500">{d.ayuda}</span>
            </span>
          </label>
        ))}
        <span className="text-xs text-slate-500">
          Por DM e historias se responde con un mensaje normal (dentro de las 24 h que da Instagram) y el reel elegido abajo no
          cuenta. Si la regla solo responde a menciones, la palabra clave se ignora.
        </span>
      </fieldset>

      <Campo
        etiqueta="Mensaje del DM"
        ayuda="Solo valen {username}, {link} y {archivo} (link de descarga del archivo; si no la usas y hay archivo, se agrega al final). Nada de textos entre corchetes como [link del PDF]. Máximo 1000 caracteres."
      >
        <textarea name="mensaje" required rows={4} maxLength={1000} defaultValue={regla?.mensaje} className={claseCampo} />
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

      <Campo
        etiqueta="Respuesta pública (opcional)"
        ayuda="Se publica como respuesta al comentario si el DM salió. Escribe una variante por línea: se elige una al azar en cada comentario. Admite {username}."
      >
        <textarea
          name="respuesta_publica"
          rows={3}
          defaultValue={regla ? variantesPublicas(regla).join("\n") : ""}
          className={claseCampo}
          placeholder={"¡Te lo mandé por DM! 📩\nRevisa tus mensajes, {username} 🙌\n¡Listo! Ya te llegó"}
        />
      </Campo>

      <fieldset className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4">
        <legend className="px-1 text-sm font-medium">Botón antes del mensaje (opcional)</legend>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="con_boton" defaultChecked={regla?.con_boton ?? false} className="mt-0.5 h-4 w-4" />
          <span>
            Mandar primero un mensaje con botón y entregar el mensaje de arriba cuando la persona lo toque
            <span className="block text-xs text-slate-500">
              Como en ManyChat. Si Instagram rechaza el botón, se manda el mensaje directo para no perder el envío.
            </span>
          </span>
        </label>
        <Campo etiqueta="Texto antes del botón" ayuda="Admite {username}.">
          <textarea name="boton_mensaje" rows={2} maxLength={640} defaultValue={regla?.boton_mensaje ?? ""} className={claseInput} placeholder={MENSAJE_BOTON_POR_DEFECTO} />
        </Campo>
        <Campo etiqueta="Texto del botón" ayuda={`Máximo ${MAX_TEXTO_BOTON} caracteres.`}>
          <input name="boton_texto" maxLength={MAX_TEXTO_BOTON} defaultValue={regla?.boton_texto ?? ""} className={claseInput} placeholder={BOTON_POR_DEFECTO} />
        </Campo>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="pedir_seguir" defaultChecked={regla?.pedir_seguir ?? false} className="mt-0.5 h-4 w-4" />
          <span>
            Pedir que siga la cuenta antes de entregar
            <span className="block text-xs text-slate-500">
              Al tocar el botón se consulta a Instagram si ya te sigue. Si no, se le pide que te siga y vuelva a tocar el botón. Si
              Instagram no dice si te sigue, se entrega igual.
            </span>
          </span>
        </label>
      </fieldset>

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="no_repetir" defaultChecked={regla?.no_repetir ?? true} className="mt-0.5 h-4 w-4" />
        <span>
          No mandar este DM dos veces a la misma persona
          <span className="block text-xs text-slate-500">Si ya lo recibió por otro comentario, no se le manda de nuevo (queda como “repetido”).</span>
        </span>
      </label>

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

      <Campo
        etiqueta="Código del link rastreable"
        ayuda={`El {link} y el {archivo} del DM salen como ${urlBase ?? "https://tu-app"}/r/<código> (y /r/<código>/archivo) y cuentan clics. Déjalo vacío para usar uno a partir de la palabra clave. Minúsculas, números y guiones.`}
      >
        <input
          name="codigo"
          defaultValue={regla?.codigo ?? ""}
          pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{0,39}"
          maxLength={40}
          className={claseCampo}
          placeholder={regla ? "" : "pie"}
        />
      </Campo>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="activa" defaultChecked={regla?.activa ?? true} className="h-4 w-4" />
        Regla activa
      </label>

      <VistaPreviaDm
        urlBase={urlBase}
        codigoActual={regla?.codigo ?? null}
        archivoActual={regla?.archivo_token && regla.archivo_nombre ? { nombre: regla.archivo_nombre, token: regla.archivo_token } : null}
      />

      <RevisionRegla
        id={regla?.id ?? null}
        otras={otras
          .filter((o) => o.id !== regla?.id)
          .map(({ id, palabra_clave, palabras_clave, reel_id, activa, disparadores }) => ({ id, palabra_clave, palabras_clave, reel_id, activa, disparadores }))}
        tieneArchivoActual={Boolean(regla?.archivo_token)}
      />

      <div className="flex gap-2">
        <BotonEnviar pendiente="Guardando…">{regla ? "Guardar cambios" : "Crear regla"}</BotonEnviar>
        <EnlaceBoton href="/panel/reglas" variante="secundario">
          Cancelar
        </EnlaceBoton>
      </div>
    </form>
  );
}
