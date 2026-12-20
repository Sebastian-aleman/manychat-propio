"use client";

import { useEffect, useRef, useState } from "react";
import { codigoDesde } from "@/lib/links";
import { separarPalabrasClave } from "@/lib/motor/normalizar";
import { armarMensajeBoton, armarMensajeDm, llenarPlantilla } from "@/lib/motor/plantilla";

interface Vista {
  boton: { texto: string; boton: string } | null;
  kit: string;
  publica: string[];
  pedirSeguir: boolean;
}

const USUARIO = "tu_seguidor";

/**
 * Vista previa del DM tal como lo verá la persona (con un @usuario de ejemplo).
 * Lee el <form> que la contiene y se actualiza mientras escribes; usa las mismas funciones que el motor.
 */
export function VistaPreviaDm({
  urlBase,
  codigoActual,
  archivoActual,
}: {
  urlBase: string | null;
  codigoActual: string | null;
  archivoActual: { nombre: string; token: string } | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [vista, setVista] = useState<Vista | null>(null);

  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const calcular = () => {
      const fd = new FormData(form);
      const txt = (n: string) => String(fd.get(n) ?? "").trim() || null;
      const archivo = fd.get("archivo");
      const archivoNuevo = archivo instanceof File && archivo.size > 0 ? archivo.name : null;
      const quitar = fd.get("quitar_archivo") === "on";
      const nombreArchivo = archivoNuevo ?? (archivoActual && !quitar ? archivoActual.nombre : null);
      const codigo = txt("codigo")?.toLowerCase() ?? codigoActual ?? codigoDesde(separarPalabrasClave(txt("palabra_clave") ?? "")[0] ?? "");
      const regla = {
        mensaje: txt("mensaje") ?? "",
        link: txt("link"),
        archivo_token: nombreArchivo ? (archivoActual?.token ?? "nuevo") : null,
        archivo_nombre: nombreArchivo,
        codigo: codigo || null,
      };
      const conBoton = fd.get("con_boton") === "on";
      setVista({
        boton: conBoton ? armarMensajeBoton({ boton_mensaje: txt("boton_mensaje"), boton_texto: txt("boton_texto") }, USUARIO) : null,
        kit: armarMensajeDm(regla, USUARIO, urlBase ?? "https://tu-app.vercel.app").texto,
        publica: (txt("respuesta_publica") ?? "")
          .split(/\r?\n/)
          .map((v) => llenarPlantilla(v, { username: USUARIO }))
          .filter(Boolean),
        pedirSeguir: conBoton && fd.get("pedir_seguir") === "on",
      });
    };
    calcular();
    form.addEventListener("input", calcular);
    form.addEventListener("change", calcular);
    return () => {
      form.removeEventListener("input", calcular);
      form.removeEventListener("change", calcular);
    };
  }, [urlBase, codigoActual, archivoActual]);

  return (
    <div ref={ref} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">Vista previa del DM</span>
        <span className="text-xs text-slate-500">como lo vería @{USUARIO}</span>
      </div>
      {vista && (
        <div className="flex flex-col gap-2">
          {vista.boton && (
            <>
              <Burbuja>
                {vista.boton.texto}
                <span className="mt-2 block rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-center text-sm font-medium text-blue-600">
                  {vista.boton.boton}
                </span>
              </Burbuja>
              <p className="text-center text-xs text-slate-500">
                Al tocar el botón{vista.pedirSeguir ? " (y si ya sigue la cuenta)" : ""}:
              </p>
            </>
          )}
          <Burbuja>{vista.kit || <span className="text-slate-400">(escribe el mensaje)</span>}</Burbuja>
          {vista.publica.length > 0 && (
            <div className="mt-1 border-t border-slate-200 pt-2 text-xs text-slate-600">
              <span className="font-medium">Respuesta pública</span>
              {vista.publica.length > 1 ? ` (una de ${vista.publica.length} al azar)` : ""}: “{vista.publica[0]}”
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Burbuja({ children }: { children: React.ReactNode }) {
  return (
    <div className="max-w-[85%] self-start whitespace-pre-wrap break-words rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm shadow-sm ring-1 ring-slate-200">
      {children}
    </div>
  );
}
