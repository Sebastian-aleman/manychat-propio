import type { Regla } from "@/lib/db/tipos";
import { contienePalabraClave } from "./normalizar";

/**
 * Devuelve la regla que aplica al comentario, o null.
 * Prioridad: reglas del reel concreto antes que las globales (reel_id null); luego id menor.
 */
export function buscarRegla(reglas: Regla[], texto: string, mediaId: string | null): Regla | null {
  const candidatas = reglas
    .filter((r) => r.activa)
    // Una regla de reel solo aplica a ese reel; sin media_id en el evento solo aplican las globales.
    .filter((r) => !r.reel_id?.trim() || (mediaId !== null && r.reel_id.trim() === mediaId))
    .filter((r) => contienePalabraClave(texto, r.palabra_clave))
    .sort((a, b) => {
      const espA = a.reel_id?.trim() ? 0 : 1;
      const espB = b.reel_id?.trim() ? 0 : 1;
      return espA - espB || a.id - b.id;
    });
  return candidatas[0] ?? null;
}
