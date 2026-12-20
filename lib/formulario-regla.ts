import type { DatosRegla } from "@/lib/db/panel";
import type { Disparador } from "@/lib/db/tipos";
import { FORMATO_CODIGO } from "@/lib/links";
import { MAX_TEXTO_BOTON } from "@/lib/motor/plantilla";
import { separarPalabrasClave } from "@/lib/motor/normalizar";

export const DISPARADORES: Array<{ valor: Disparador; nombre: string; ayuda: string }> = [
  { valor: "comentario", nombre: "Comentario en un reel o publicación", ayuda: "Responde con una private reply." },
  { valor: "dm", nombre: "Palabra clave por DM", ayuda: "Alguien te escribe la palabra por mensaje directo." },
  { valor: "historia_respuesta", nombre: "Respuesta a una historia", ayuda: "Alguien responde una de tus historias con la palabra." },
  { valor: "historia_mencion", nombre: "Mención en una historia", ayuda: "Alguien te menciona en su historia (no lleva palabra clave)." },
];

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
  // El editor manda "disparadores_en_form"; un formulario viejo sin casillas = solo comentarios.
  const elegidos = formData.has("disparadores_en_form") ? formData.getAll("disparadores") : ["comentario"];
  const disparadores = DISPARADORES.map((d) => d.valor).filter((d) => elegidos.includes(d));
  const soloMencion = disparadores.length === 1 && disparadores[0] === "historia_mencion";
  let palabras = separarPalabrasClave(String(formData.get("palabra_clave") ?? ""));
  if (!palabras.length && soloMencion) palabras = ["mencion"];
  const conBoton = formData.get("con_boton") === "on";
  const botonTexto = texto(formData, "boton_texto");
  const codigo = texto(formData, "codigo")?.toLowerCase() ?? null;
  const variantes = separarVariantes(String(formData.get("respuesta_publica") ?? ""));
  const mensaje = texto(formData, "mensaje");
  const link = texto(formData, "link");
  const reel = texto(formData, "reel_id");
  const reelManual = texto(formData, "reel_id_manual");
  if (!disparadores.length) return "Elige al menos un disparador";
  if (!palabras.length) return "Falta la palabra clave";
  if (botonTexto && botonTexto.length > MAX_TEXTO_BOTON) return `El texto del botón puede tener hasta ${MAX_TEXTO_BOTON} caracteres`;
  if (codigo && !FORMATO_CODIGO.test(codigo)) return "El código del link solo puede tener minúsculas, números y guiones (máx. 40)";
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
    disparadores,
    con_boton: conBoton,
    boton_mensaje: texto(formData, "boton_mensaje"),
    boton_texto: botonTexto,
    pedir_seguir: conBoton && formData.get("pedir_seguir") === "on",
    codigo,
    reel_id: reelId,
    activa: formData.get("activa") === "on",
  };
}
