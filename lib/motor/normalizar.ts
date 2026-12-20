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
 * Quita las letras estiradas de una palabra ya normalizada, para que "PIEE", "guiaaa" o "pizzzza"
 * coincidan con "pie", "guia" y "pizza":
 *  - vocales repetidas → una ("guiaa" → "guia", "leer" → "ler");
 *  - 3 o más consonantes iguales → dos ("pizzzza" → "pizza"; "perro" sigue distinto de "pero");
 *  - letras repetidas al final → una ("full" → "ful", "piee" → "pie").
 * Se aplica igual a la palabra clave y al comentario, así que la comparación es simétrica.
 */
export function quitarEstirado(palabra: string): string {
  return palabra
    .replace(/([aeiou])\1+/g, "$1")
    .replace(/(\p{L})\1{2,}/gu, "$1$1")
    .replace(/(\p{L})\1+$/u, "$1");
}

/** normalizar + quitarEstirado en cada palabra. */
export function normalizarFlexible(texto: string): string {
  const n = normalizar(texto);
  return n ? n.split(" ").map(quitarEstirado).join(" ") : "";
}

/**
 * ¿El texto contiene la palabra clave como palabra/frase completa?
 * "info" coincide con "mandame info pls" pero no con "informacion". Ignora mayúsculas, acentos,
 * signos y emojis alrededor ("PIE!!🔥") y letras estiradas ("PIEE").
 */
export function contienePalabraClave(texto: string, palabraClave: string): boolean {
  const clave = normalizarFlexible(palabraClave);
  if (!clave) return false;
  return ` ${normalizarFlexible(texto)} `.includes(` ${clave} `);
}

/** ¿Coincide con alguna de las palabras clave (sinónimos)? */
export function contieneAlguna(texto: string, claves: string[]): boolean {
  return claves.some((c) => contienePalabraClave(texto, c));
}

/**
 * Lee la lista de sinónimos del formulario: separados por coma o salto de línea, sin repetidos
 * (comparados normalizados) y sin vacíos. Conserva cómo los escribiste.
 */
export function separarPalabrasClave(entrada: string): string[] {
  const vistas = new Set<string>();
  const salida: string[] = [];
  for (const parte of entrada.split(/[,\n;]+/)) {
    const limpia = parte.trim().replace(/\s+/g, " ");
    const clave = normalizarFlexible(limpia);
    if (!clave || vistas.has(clave)) continue;
    vistas.add(clave);
    salida.push(limpia);
  }
  return salida;
}
