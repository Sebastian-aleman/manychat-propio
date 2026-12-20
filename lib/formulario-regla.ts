import type { DatosRegla } from "@/lib/db/panel";
import { separarPalabrasClave } from "@/lib/motor/normalizar";

export const MAX_PALABRAS_CLAVE = 20;
export const MAX_VARIANTES_PUBLICAS = 10;

/** Variantes de la respuesta pública: una por línea, sin vacías ni repetidas. */
export function separarVariantes(entrada: string): string[] {
  return [...new Set(entrada.split(/\r?\n/).map((v) => v.trim()).filter(Boolean))];
}

function texto(formData: FormData, campo: string): string | null {
  const v = String(formData.get(campo) ?? "").trim();
  return v === "" ? null : v;
}

/** Valida el formulario. Devuelve los datos o un mensaje de error. */
export function leerRegla(formData: FormData): DatosRegla | string {
  const palabras = separarPalabrasClave(String(formData.get("palabra_clave") ?? ""));
  const variantes = separarVariantes(String(formData.get("respuesta_publica") ?? ""));
  const mensaje = texto(formData, "mensaje");
  const link = texto(formData, "link");
  const reel = texto(formData, "reel_id");
  const reelManual = texto(formData, "reel_id_manual");
  if (!palabras.length) return "Falta la palabra clave";
  if (palabras.length > MAX_PALABRAS_CLAVE) return `Máximo ${MAX_PALABRAS_CLAVE} palabras clave por regla`;
  if (variantes.length > MAX_VARIANTES_PUBLICAS) return `Máximo ${MAX_VARIANTES_PUBLICAS} variantes de respuesta pública`;
  if (variantes.some((v) => v.length > 1000)) return "Cada respuesta pública puede tener hasta 1000 caracteres";
  if (!mensaje) return "Falta el mensaje";
  if (mensaje.length > 1000) return "El mensaje no puede pasar de 1000 caracteres";
  if (link && !/^https?:\/\/\S+$/i.test(link)) return "El link debe empezar con http:// o https://";
  if (reelManual && !/^\d+$/.test(reelManual)) {
    return "El ID del reel debe ser solo números (no el link). Elige el reel en la lista si no lo tienes.";
  }
  const reelId = reelManual ?? (reel && reel !== "global" ? reel : null);
  return {
    palabra_clave: palabras[0],
    palabras_clave: palabras,
    mensaje,
    link,
    respuesta_publica: variantes[0] ?? null,
    respuestas_publicas: variantes,
    no_repetir: formData.get("no_repetir") === "on",
    reel_id: reelId,
    activa: formData.get("activa") === "on",
  };
}
