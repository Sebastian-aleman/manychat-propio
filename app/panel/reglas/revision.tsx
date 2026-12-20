"use client";

import { useEffect, useRef, useState } from "react";
import { separarPalabrasClave } from "@/lib/motor/normalizar";
import { type Problema, type ReglaComparable, revisarChoques, revisarContenido } from "@/lib/validar-regla";

const ETIQUETAS: Record<Problema["campo"], string> = {
  palabra_clave: "Palabra clave",
  mensaje: "Mensaje",
  respuesta_publica: "Respuesta pública",
  link: "Link",
  reel: "Reel",
};

/**
 * Revisa el formulario de la regla mientras se escribe: errores (no deja enviar) y avisos.
 * Lee los campos del <form> que la contiene, así no hay que convertir el formulario en cliente.
 * El servidor repite las mismas validaciones al guardar.
 */
export function RevisionRegla({
  id,
  otras,
  tieneArchivoActual,
}: {
  id: number | null;
  otras: ReglaComparable[];
  tieneArchivoActual: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [problemas, setProblemas] = useState<Problema[]>([]);

  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const campo = (nombre: string) => form.elements.namedItem(nombre) as HTMLInputElement | HTMLTextAreaElement | null;

    const revisar = () => {
      const fd = new FormData(form);
      const txt = (n: string) => String(fd.get(n) ?? "").trim() || null;
      const archivo = fd.get("archivo");
      const archivoNuevo = archivo instanceof File && archivo.size > 0;
      const tieneArchivo = archivoNuevo || (tieneArchivoActual && fd.get("quitar_archivo") !== "on");
      const reel = txt("reel_id");
      const reelId = txt("reel_id_manual") ?? (reel && reel !== "global" ? reel : null);
      const palabras = separarPalabrasClave(txt("palabra_clave") ?? "");
      const variantes = (txt("respuesta_publica") ?? "").split(/\r?\n/).map((v) => v.trim()).filter(Boolean);
      const lista = [
        ...revisarContenido({
          mensaje: txt("mensaje") ?? "",
          respuesta_publica: variantes[0] ?? null,
          respuestas_publicas: variantes,
          link: txt("link"),
          tieneArchivo,
        }),
        ...revisarChoques(
          {
            id,
            palabra_clave: palabras[0] ?? "",
            palabras_clave: palabras,
            reel_id: reelId,
            activa: fd.get("activa") === "on",
            disparadores: fd.getAll("disparadores").map(String) as ReglaComparable["disparadores"],
          },
          otras,
        ),
      ];
      // Los errores bloquean el envío en el navegador (mensaje nativo en el campo).
      for (const nombre of ["palabra_clave", "mensaje", "respuesta_publica"] as const) {
        const el = campo(nombre);
        const error = lista.find((p) => p.campo === nombre && p.nivel === "error");
        el?.setCustomValidity(error?.texto ?? "");
        el?.setAttribute("aria-invalid", String(Boolean(error)));
      }
      setProblemas(lista);
    };

    revisar();
    form.addEventListener("input", revisar);
    form.addEventListener("change", revisar);
    return () => {
      form.removeEventListener("input", revisar);
      form.removeEventListener("change", revisar);
    };
  }, [id, otras, tieneArchivoActual]);

  return (
    <div ref={ref} aria-live="polite" className="flex flex-col gap-2 empty:hidden">
      {problemas.map((p, i) => (
        <p
          key={i}
          className={`rounded-lg p-3 text-sm ${p.nivel === "error" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-800"}`}
        >
          <strong>{p.nivel === "error" ? "Error" : "Aviso"} · {ETIQUETAS[p.campo]}:</strong> {p.texto}
        </p>
      ))}
    </div>
  );
}
