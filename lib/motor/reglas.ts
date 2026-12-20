import type { Disparador, Regla } from "@/lib/db/tipos";
import { contieneAlguna } from "./normalizar";

/** Palabras clave de la regla: los sinónimos si hay, o la palabra principal (reglas viejas). */
export function clavesDe(regla: Pick<Regla, "palabra_clave"> & { palabras_clave?: string[] | null }): string[] {
  const lista = (regla.palabras_clave ?? []).filter((c) => c.trim() !== "");
  return lista.length ? lista : [regla.palabra_clave];
}

/** Disparadores de la regla. Las reglas viejas solo responden a comentarios. */
export function disparadoresDe(regla: { disparadores?: Disparador[] | null }): Disparador[] {
  return regla.disparadores?.length ? regla.disparadores : ["comentario"];
}

/**
 * Devuelve la regla que aplica al comentario, o null.
 * Prioridad: reglas del reel concreto antes que las globales (reel_id null); luego id menor.
 */
export function buscarRegla(reglas: Regla[], texto: string, mediaId: string | null): Regla | null {
  const candidatas = reglas
    .filter((r) => r.activa)
    .filter((r) => disparadoresDe(r).includes("comentario"))
    // Una regla de reel solo aplica a ese reel; sin media_id en el evento solo aplican las globales.
    .filter((r) => !r.reel_id?.trim() || (mediaId !== null && r.reel_id.trim() === mediaId))
    .filter((r) => contieneAlguna(texto, clavesDe(r)))
    .sort((a, b) => {
      const espA = a.reel_id?.trim() ? 0 : 1;
      const espB = b.reel_id?.trim() ? 0 : 1;
      return espA - espB || a.id - b.id;
    });
  return candidatas[0] ?? null;
}

/**
 * Regla para un mensaje directo (palabra clave por DM o respuesta a historia) o una mención en
 * historia. El reel de la regla no se mira: solo limita a los comentarios. Una mención no lleva
 * texto que comparar: aplica la regla de mención activa más antigua.
 */
export function buscarReglaMensaje(reglas: Regla[], disparador: Exclude<Disparador, "comentario">, texto: string | null): Regla | null {
  const candidatas = reglas
    .filter((r) => r.activa && disparadoresDe(r).includes(disparador))
    .filter((r) => disparador === "historia_mencion" || (texto !== null && contieneAlguna(texto, clavesDe(r))))
    .sort((a, b) => a.id - b.id);
  return candidatas[0] ?? null;
}
