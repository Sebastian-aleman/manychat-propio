import { contienePalabraClave, normalizarFlexible } from "@/lib/motor/normalizar";
import type { Disparador } from "@/lib/db/tipos";
import { clavesDe, disparadoresDe } from "@/lib/motor/reglas";

/**
 * Validaciones de una regla que comparten el editor (en vivo, en el navegador) y el servidor
 * (al guardar). Funciones puras: sin base de datos ni Next.
 */

export const VARIABLES_VALIDAS = ["username", "link", "archivo"] as const;

export interface Problema {
  campo: "palabra_clave" | "mensaje" | "respuesta_publica" | "link" | "reel";
  /** error = no se puede guardar; aviso = se puede guardar, pero conviene revisarlo. */
  nivel: "error" | "aviso";
  texto: string;
}

/** Errores de una plantilla: textos entre corchetes, variables desconocidas y llaves sueltas. */
export function erroresPlantilla(plantilla: string): string[] {
  const errores: string[] = [];
  for (const m of plantilla.matchAll(/\[[^\]\n]*\]?/g)) {
    errores.push(`"${m[0]}" está entre corchetes: parece un hueco sin llenar. Pon el texto real o usa {link} / {archivo}.`);
  }
  for (const m of plantilla.matchAll(/\{([^{}\n]*)\}/g)) {
    const nombre = m[1].trim();
    if (!(VARIABLES_VALIDAS as readonly string[]).includes(nombre)) {
      errores.push(`{${m[1]}} no es una variable válida. Solo valen {username}, {link} y {archivo}.`);
    }
  }
  if (/[{}]/.test(plantilla.replace(/\{[^{}\n]*\}/g, ""))) {
    errores.push("Hay una llave { o } suelta. Las variables se escriben así: {username}.");
  }
  return errores;
}

export function usaVariable(plantilla: string, nombre: (typeof VARIABLES_VALIDAS)[number]): boolean {
  return plantilla.includes(`{${nombre}}`);
}

export interface ContenidoRegla {
  mensaje: string;
  respuesta_publica: string | null;
  /** Variantes de la respuesta pública (si hay, reemplazan a respuesta_publica). */
  respuestas_publicas?: string[] | null;
  link: string | null;
  /** La regla tiene (o va a tener al guardar) un archivo. */
  tieneArchivo: boolean;
}

/** Errores y avisos del contenido de la regla (mensaje, respuesta pública, link, archivo). */
export function revisarContenido(r: ContenidoRegla): Problema[] {
  const problemas: Problema[] = [];
  for (const texto of erroresPlantilla(r.mensaje)) problemas.push({ campo: "mensaje", nivel: "error", texto });
  const variantes = r.respuestas_publicas?.length ? r.respuestas_publicas : [r.respuesta_publica ?? ""];
  const publica = variantes.join("\n");
  for (const texto of erroresPlantilla(publica)) problemas.push({ campo: "respuesta_publica", nivel: "error", texto });

  if (usaVariable(r.mensaje, "link") && !r.link) {
    problemas.push({ campo: "mensaje", nivel: "error", texto: "El mensaje usa {link} pero la regla no tiene link: quedaría vacío." });
  }
  if (usaVariable(r.mensaje, "archivo") && !r.tieneArchivo) {
    problemas.push({ campo: "mensaje", nivel: "error", texto: "El mensaje usa {archivo} pero la regla no tiene archivo: quedaría vacío." });
  }
  if (usaVariable(publica, "link") && !r.link) {
    problemas.push({ campo: "respuesta_publica", nivel: "error", texto: "La respuesta pública usa {link} pero la regla no tiene link." });
  }
  if (usaVariable(publica, "archivo") && !r.tieneArchivo) {
    problemas.push({ campo: "respuesta_publica", nivel: "error", texto: "La respuesta pública usa {archivo} pero la regla no tiene archivo." });
  }

  const conVariables = VARIABLES_VALIDAS.some((v) => usaVariable(r.mensaje, v));
  if (!r.link && !r.tieneArchivo && !conVariables) {
    problemas.push({
      campo: "mensaje",
      nivel: "aviso",
      texto: "La regla no tiene link ni archivo y el mensaje no usa variables: la persona solo recibirá ese texto.",
    });
  }
  return problemas;
}

// --- choques entre reglas -----------------------------------------------------------------------

export interface ReglaComparable {
  id: number | null;
  palabra_clave: string;
  /** Sinónimos; si faltan, solo palabra_clave. */
  palabras_clave?: string[] | null;
  disparadores?: Disparador[] | null;
  reel_id: string | null;
  activa: boolean;
}

const esGlobal = (r: Pick<ReglaComparable, "reel_id">) => !r.reel_id;
const mismoAlcance = (a: ReglaComparable, b: ReglaComparable) => (a.reel_id || null) === (b.reel_id || null);
const nombre = (r: ReglaComparable) => `"${r.palabra_clave}"${r.id ? ` (#${r.id})` : ""}`;

/**
 * Compara la regla que se va a guardar con las demás reglas activas de la cuenta.
 * - Misma palabra clave (normalizada) y mismo reel, o las dos globales: error (no se sabría cuál manda).
 * - Una de reel y otra global con la misma palabra: aviso; en ese reel gana la del reel.
 * - Una palabra clave que contiene a otra ("guia" y "guia gratis"): aviso de cuál gana.
 * Si la regla que se guarda está apagada no choca con nada.
 */
export function revisarChoques(candidata: ReglaComparable, otras: ReglaComparable[]): Problema[] {
  if (!candidata.activa) return [];
  const claves = clavesDe(candidata).map(normalizarFlexible).filter(Boolean);
  if (!claves.length) return [];
  const problemas: Problema[] = [];

  for (const otra of otras) {
    if (!otra.activa || (candidata.id !== null && otra.id === candidata.id)) continue;
    // Solo chocan si comparten disparador. Por DM o historia el reel no cuenta.
    const comunes = disparadoresDe(candidata).filter((d) => disparadoresDe(otra).includes(d));
    if (!comunes.length) continue;
    if (!comunes.includes("comentario")) {
      if (comunes.length === 1 && comunes[0] === "historia_mencion") {
        problemas.push({
          campo: "palabra_clave",
          nivel: "aviso",
          texto: `La regla ${nombre(otra)} también responde a menciones en historias: ${ganaSobre(candidata, otra) ? "ganaría esta" : `ganaría ${nombre(otra)}`} (la más antigua).`,
        });
        continue;
      }
      const clavesOtraMsj = clavesDe(otra).map(normalizarFlexible).filter(Boolean);
      const igualesMsj = claves.filter((c) => clavesOtraMsj.includes(c));
      if (igualesMsj.length) {
        problemas.push({
          campo: "palabra_clave",
          nivel: "error",
          texto: `La regla activa ${nombre(otra)} ya responde a ${igualesMsj.map((c) => `"${c}"`).join(", ")} por DM o historia. Apágala o cambia la palabra.`,
        });
      }
      continue;
    }
    // Solo chocan si las dos pueden aplicar al mismo reel.
    const compartenReel = mismoAlcance(candidata, otra) || esGlobal(candidata) || esGlobal(otra);
    if (!compartenReel) continue;
    const clavesOtra = clavesDe(otra).map(normalizarFlexible).filter(Boolean);

    const iguales = claves.filter((c) => clavesOtra.includes(c));
    if (iguales.length) {
      const cuales = iguales.map((c) => `"${c}"`).join(", ");
      if (mismoAlcance(candidata, otra)) {
        problemas.push({
          campo: "palabra_clave",
          nivel: "error",
          texto: esGlobal(candidata)
            ? `La regla global activa ${nombre(otra)} ya usa ${cuales}. Apágala o cambia la palabra.`
            : `La regla activa ${nombre(otra)} ya usa ${cuales} en este mismo reel. Apágala o cambia la palabra.`,
        });
      } else if (esGlobal(candidata)) {
        problemas.push({
          campo: "palabra_clave",
          nivel: "aviso",
          texto: `La regla ${nombre(otra)} usa ${cuales} en el reel ${otra.reel_id}: en ese reel gana la del reel; en los demás, esta.`,
        });
      } else {
        problemas.push({
          campo: "palabra_clave",
          nivel: "aviso",
          texto: `La regla global ${nombre(otra)} usa ${cuales}: en este reel gana esta; en los demás, la global.`,
        });
      }
      continue;
    }

    // Una palabra clave dentro de la otra: un comentario puede activar las dos.
    const par = claves
      .flatMap((a) => clavesOtra.map((b) => [a, b] as const))
      .find(([a, b]) => contienePalabraClave(a, b) || contienePalabraClave(b, a));
    if (par) {
      const [a, b] = par;
      problemas.push({
        campo: "palabra_clave",
        nivel: "aviso",
        texto: `Un comentario que diga "${a.length > b.length ? a : b}" activa también la regla ${nombre(otra)}. ${
          ganaSobre(candidata, otra) ? "Ganaría esta" : `Ganaría ${nombre(otra)}`
        } (${motivoPrioridad(candidata, otra)}).`,
      });
    }
  }
  return problemas;
}

/** Misma prioridad que el motor (lib/motor/reglas.ts): reel antes que global; luego id menor. */
function ganaSobre(a: ReglaComparable, b: ReglaComparable): boolean {
  if (esGlobal(a) !== esGlobal(b)) return !esGlobal(a);
  if (a.id === null) return false; // una regla nueva tendrá un id mayor
  return b.id === null || a.id < b.id;
}

function motivoPrioridad(a: ReglaComparable, b: ReglaComparable): string {
  return esGlobal(a) !== esGlobal(b) ? "la del reel va antes que la global" : "entre iguales gana la más antigua";
}

export const soloErrores = (p: Problema[]) => p.filter((x) => x.nivel === "error");
export const soloAvisos = (p: Problema[]) => p.filter((x) => x.nivel === "aviso");
