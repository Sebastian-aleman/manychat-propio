export interface VariablesPlantilla {
  username?: string | null;
  link?: string | null;
}

/** Reemplaza {username} y {link}. Valores ausentes se reemplazan por cadena vacía. */
export function llenarPlantilla(plantilla: string, vars: VariablesPlantilla): string {
  return plantilla
    .replaceAll("{username}", vars.username ?? "")
    .replaceAll("{link}", vars.link ?? "")
    .trim();
}
