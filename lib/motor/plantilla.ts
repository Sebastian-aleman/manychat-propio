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
/** Links rastreables propios: /r/<codigo> → link; /r/<codigo>/archivo → archivo. Cuentan clics. */
export function urlRastreable(urlBase: string, codigo: string, tipo: "link" | "archivo"): string {
  const base = `${urlBase.replace(/\/+$/, "")}/r/${codigo}`;
  return tipo === "archivo" ? `${base}/archivo` : base;
}

/**
 * Links que van en el DM. Con código y URL pública: los rastreables (cuentan clics). Sin código
 * (o sin APP_URL): el link original y /archivo/<token>, como antes.
 */
export function linksDeRegla(
  regla: Pick<Regla, "link" | "archivo_token" | "codigo">,
  urlBase: string | null | undefined,
): { link: string | null; archivo: string | null } {
  const rastrear = Boolean(urlBase && regla.codigo);
  const link = regla.link ? (rastrear ? urlRastreable(urlBase!, regla.codigo!, "link") : regla.link) : null;
  const archivo =
    regla.archivo_token && urlBase
      ? rastrear
        ? urlRastreable(urlBase, regla.codigo!, "archivo")
        : urlDescarga(urlBase, regla.archivo_token)
      : null;
  return { link, archivo };
}

export function armarMensajeDm(
  regla: Pick<Regla, "mensaje" | "link" | "archivo_token" | "archivo_nombre" | "codigo">,
  username: string | null,
  urlBase: string | null | undefined,
): MensajeDm {
  const tieneArchivo = Boolean(regla.archivo_token);
  const { link, archivo: url } = linksDeRegla(regla, urlBase);
  const vars = { username, link, archivo: url };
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

/** Variantes de la respuesta pública (las vacías no cuentan). */
export function variantesPublicas(regla: Pick<Regla, "respuesta_publica" | "respuestas_publicas">): string[] {
  const lista = (regla.respuestas_publicas ?? []).map((v) => v.trim()).filter(Boolean);
  if (lista.length) return lista;
  return regla.respuesta_publica?.trim() ? [regla.respuesta_publica.trim()] : [];
}

/** Elige una variante al azar (`aleatorio` en [0, 1)). null si la regla no tiene respuesta pública. */
export function elegirRespuestaPublica(
  regla: Pick<Regla, "respuesta_publica" | "respuestas_publicas">,
  aleatorio: () => number,
): string | null {
  const lista = variantesPublicas(regla);
  if (!lista.length) return null;
  const i = Math.min(lista.length - 1, Math.floor(aleatorio() * lista.length));
  return lista[i];
}

/** Texto del botón por defecto (Meta limita el título de un botón a 20 caracteres). */
export const BOTON_POR_DEFECTO = "Envíamelo";
export const MENSAJE_BOTON_POR_DEFECTO = "¡Hola {username}! Toca el botón y te lo paso 👇";
export const MAX_TEXTO_BOTON = 20;
export const MENSAJE_SEGUIR =
  "Para recibirlo, primero sigue la cuenta 🙌 Cuando ya la sigas, vuelve a tocar el botón.";

/** Primer mensaje de una regla con botón (texto + botón). */
export function armarMensajeBoton(
  regla: Pick<Regla, "boton_mensaje" | "boton_texto">,
  username: string | null,
): { texto: string; boton: string } {
  const texto = llenarPlantilla(regla.boton_mensaje?.trim() || MENSAJE_BOTON_POR_DEFECTO, { username }).slice(0, 640);
  const boton = (regla.boton_texto?.trim() || BOTON_POR_DEFECTO).slice(0, MAX_TEXTO_BOTON);
  return { texto, boton };
}

/** Payload del botón: identifica la regla y el comentario de origen (o "dm"). */
export function payloadKit(reglaId: number, origen: string | null): string {
  return `kit:${reglaId}:${origen ?? "dm"}`;
}

export function leerPayloadKit(payload: string | null | undefined): { reglaId: number; commentId: string | null } | null {
  const m = /^kit:(\d+):(.+)$/.exec(payload ?? "");
  if (!m) return null;
  return { reglaId: Number(m[1]), commentId: m[2] === "dm" ? null : m[2] };
}
