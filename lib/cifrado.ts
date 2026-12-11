import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Cifrado de tokens con AES-256-GCM.
 * Formato guardado: "v1:<iv base64>:<tag base64>:<datos base64>".
 * La clave (ENCRYPTION_KEY) son 32 bytes en base64 (44 caracteres) o en hex (64 caracteres).
 * Genérala con:  openssl rand -base64 32
 *
 * Este archivo solo importa node:crypto para poder usarlo también desde scripts/ con Node.
 */

const PREFIJO = "v1";

export function leerClave(clave: string | undefined): Buffer {
  if (!clave) throw new Error("Falta la variable de entorno ENCRYPTION_KEY");
  const limpia = clave.trim();
  const buf = /^[0-9a-f]{64}$/i.test(limpia) ? Buffer.from(limpia, "hex") : Buffer.from(limpia, "base64");
  if (buf.length !== 32) {
    throw new Error("ENCRYPTION_KEY debe ser de 32 bytes (base64 de 44 caracteres o hex de 64)");
  }
  return buf;
}

export function cifrar(texto: string, clave: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", clave, iv);
  const datos = Buffer.concat([cipher.update(texto, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIJO, iv.toString("base64"), tag.toString("base64"), datos.toString("base64")].join(":");
}

export function descifrar(cifrado: string, clave: Buffer): string {
  const partes = cifrado.split(":");
  if (partes.length !== 4 || partes[0] !== PREFIJO) {
    throw new Error("Formato de token cifrado no reconocido");
  }
  const [, iv, tag, datos] = partes;
  const decipher = createDecipheriv("aes-256-gcm", clave, Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  try {
    return Buffer.concat([decipher.update(Buffer.from(datos, "base64")), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("No se pudo descifrar el token (¿ENCRYPTION_KEY distinta o dato alterado?)");
  }
}
