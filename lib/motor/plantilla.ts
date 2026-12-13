import { urlDescarga } from "@/lib/archivos";
import type { Regla } from "@/lib/db/tipos";

/** Instagram limita el texto de un mensaje a 1000 caracteres. */
export const LIMITE_TEXTO_DM = 1000;

export interface VariablesPlantilla {
  username?: string | null;
  link?: string | null;
  archivo?: string | null;
}

/** Reemplaza {username}, {link} y {archivo}. Valores ausentes se reemplazan por cadena vacía. */
export function llenarPlantilla(plantilla: string, vars: VariablesPlantilla): string {
  return plantilla
    .replaceAll("{username}", vars.username ?? "")
    .replaceAll("{link}", vars.link ?? "")
    .replaceAll("{archivo}", vars.archivo ?? "")
    .trim();
}

export interface MensajeDm {
  texto: string;
  /** La regla tiene archivo pero no hay URL pública configurada: el link no se pudo poner. */
  archivoSinLink: boolean;
}

/**
 * Texto de la private reply. Si la regla tiene archivo, el link de descarga va donde esté
 * {archivo}; si la plantilla no lo usa, se agrega al final ("📎 nombre: link").
 * Nunca pasa de 1000 caracteres: si no cabe, se recorta el texto, no el link.
 */
export function armarMensajeDm(
  regla: Pick<Regla, "mensaje" | "link" | "archivo_token" | "archivo_nombre">,
  username: string | null,
  urlBase: string | null | undefined,
): MensajeDm {
  const tieneArchivo = Boolean(regla.archivo_token);
  const url = tieneArchivo && urlBase ? urlDescarga(urlBase, regla.archivo_token!) : null;
  const vars = { username, link: regla.link, archivo: url };
  const sufijo = url ? `📎 ${regla.archivo_nombre ?? "Archivo"}: ${url}` : "";

  let texto = llenarPlantilla(regla.mensaje, vars);
  const usaVariable = regla.mensaje.includes("{archivo}");
  if (url && !usaVariable) texto = texto ? `${texto}\n\n${sufijo}` : sufijo;

  if (texto.length > LIMITE_TEXTO_DM) {
    if (url) {
      const base = llenarPlantilla(regla.mensaje, { ...vars, archivo: "" });
      const cabe = LIMITE_TEXTO_DM - sufijo.length - 3; // "…" + "\n\n"
      texto = `${base.slice(0, Math.max(0, cabe)).trimEnd()}…\n\n${sufijo}`;
    } else {
      texto = `${texto.slice(0, LIMITE_TEXTO_DM - 1)}…`;
    }
  }
  return { texto, archivoSinLink: tieneArchivo && !url };
}
