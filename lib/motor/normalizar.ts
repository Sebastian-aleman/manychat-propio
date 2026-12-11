/**
 * Normaliza texto para comparar palabras clave:
 * minúsculas, sin acentos/diacríticos, sin signos ni emojis, espacios colapsados.
 *   "¡Quiero la GUÍA!! 🔥" -> "quiero la guia"
 */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * ¿El texto contiene la palabra clave como palabra/frase completa?
 * "info" coincide con "mandame info pls" pero no con "informacion".
 */
export function contienePalabraClave(texto: string, palabraClave: string): boolean {
  const clave = normalizar(palabraClave);
  if (!clave) return false;
  return ` ${normalizar(texto)} `.includes(` ${clave} `);
}
