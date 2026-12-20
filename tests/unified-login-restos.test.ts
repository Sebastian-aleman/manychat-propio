/** Guardia: el código no debe volver a usar nada propio de "Instagram API with Instagram Login". */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = join(import.meta.dirname, "..");

function archivos(dir: string): string[] {
  return readdirSync(join(RAIZ, dir)).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    if (statSync(join(RAIZ, ruta)).isDirectory()) return archivos(ruta);
    return /\.(ts|tsx|mts)$/.test(nombre) ? [ruta] : [];
  });
}

// instagram_business_* = scopes de Instagram Login. "instagram_business_account" es el campo de la
// página en la Graph API de Facebook (Facebook Login), que sí se usa al conectar cuentas.
const PROHIBIDO = [/graph\.instagram\.com/, /ig_refresh_token/, /instagram_business_(?!account)/, /["'`/]me\/media/, /\/me\?fields/];

describe("sin restos de Instagram Login", () => {
  it.each(["lib", "app", "scripts", "proxy.ts"].flatMap((d) => (d.endsWith(".ts") ? [d] : archivos(d))))("%s", (ruta) => {
    const codigo = readFileSync(join(RAIZ, ruta), "utf8")
      .split("\n")
      .filter((l) => !/^\s*(\*|\/\/)/.test(l)) // los comentarios pueden explicar el cambio
      .join("\n");
    for (const patron of PROHIBIDO) expect(codigo, `${ruta} usa ${patron}`).not.toMatch(patron);
  });
});
