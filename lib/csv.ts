/** CSV para Excel / Google Sheets: separador coma, comillas dobles, BOM para que Excel lea los acentos. */

/** Escapa un valor. Neutraliza fórmulas (=, +, -, @) para que una hoja de cálculo no las ejecute. */
export function celdaCsv(valor: string | number | null | undefined): string {
  if (valor === null || valor === undefined) return "";
  let s = String(valor);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export function armarCsv(encabezados: string[], filas: Array<Array<string | number | null | undefined>>): string {
  const lineas = [encabezados, ...filas].map((f) => f.map(celdaCsv).join(","));
  return `\uFEFF${lineas.join("\r\n")}\r\n`;
}
