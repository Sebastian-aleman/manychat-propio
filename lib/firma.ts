import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Valida la cabecera X-Hub-Signature-256 que manda Meta:
 *   "sha256=" + HMAC-SHA256(cuerpo crudo, app secret) en hex.
 * Debe calcularse sobre el cuerpo EXACTO recibido (antes de JSON.parse).
 */
export function validarFirma(
  cuerpoCrudo: string,
  cabecera: string | null | undefined,
  secreto: string | undefined,
): boolean {
  if (!secreto || !cabecera) return false;
  const [algoritmo, firmaHex] = cabecera.split("=", 2);
  if (algoritmo !== "sha256" || !firmaHex || !/^[0-9a-f]+$/i.test(firmaHex)) return false;

  const esperada = createHmac("sha256", secreto).update(cuerpoCrudo, "utf8").digest();
  const recibida = Buffer.from(firmaHex, "hex");
  if (recibida.length !== esperada.length) return false;
  return timingSafeEqual(recibida, esperada);
}

/** Útil para tests y para firmar payloads de prueba a mano. */
export function firmar(cuerpoCrudo: string, secreto: string): string {
  return "sha256=" + createHmac("sha256", secreto).update(cuerpoCrudo, "utf8").digest("hex");
}
