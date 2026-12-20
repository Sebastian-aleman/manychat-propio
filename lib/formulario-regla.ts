import type { DatosRegla } from "@/lib/db/panel";

function texto(formData: FormData, campo: string): string | null {
  const v = String(formData.get(campo) ?? "").trim();
  return v === "" ? null : v;
}

/** Valida el formulario. Devuelve los datos o un mensaje de error. */
export function leerRegla(formData: FormData): DatosRegla | string {
  const palabra = texto(formData, "palabra_clave");
  const mensaje = texto(formData, "mensaje");
  const link = texto(formData, "link");
  const reel = texto(formData, "reel_id");
  const reelManual = texto(formData, "reel_id_manual");
  if (!palabra) return "Falta la palabra clave";
  if (!mensaje) return "Falta el mensaje";
  if (mensaje.length > 1000) return "El mensaje no puede pasar de 1000 caracteres";
  if (link && !/^https?:\/\/\S+$/i.test(link)) return "El link debe empezar con http:// o https://";
  if (reelManual && !/^\d+$/.test(reelManual)) {
    return "El ID del reel debe ser solo números (no el link). Elige el reel en la lista si no lo tienes.";
  }
  const reelId = reelManual ?? (reel && reel !== "global" ? reel : null);
  return {
    palabra_clave: palabra,
    mensaje,
    link,
    respuesta_publica: texto(formData, "respuesta_publica"),
    reel_id: reelId,
    activa: formData.get("activa") === "on",
  };
}
