import { describe, expect, it } from "vitest";
import { cifrar, descifrar, leerClave } from "@/lib/cifrado";
import { CLAVE_PRUEBA } from "./fixtures/payloads";

describe("cifrado AES-256-GCM", () => {
  it("cifra y descifra (ida y vuelta)", () => {
    const c = cifrar("IGAAT-token-secreto", CLAVE_PRUEBA);
    expect(c).toMatch(/^v1:[^:]+:[^:]+:[^:]+$/);
    expect(c).not.toContain("IGAAT");
    expect(descifrar(c, CLAVE_PRUEBA)).toBe("IGAAT-token-secreto");
  });

  it("usa un IV aleatorio: el mismo texto da cifrados distintos", () => {
    expect(cifrar("x", CLAVE_PRUEBA)).not.toBe(cifrar("x", CLAVE_PRUEBA));
  });

  it("falla con otra clave", () => {
    const c = cifrar("secreto", CLAVE_PRUEBA);
    expect(() => descifrar(c, Buffer.alloc(32, 1))).toThrow(/No se pudo descifrar/);
  });

  it("detecta datos alterados (tag de autenticación)", () => {
    const [v, iv, tag, datos] = cifrar("secreto", CLAVE_PRUEBA).split(":");
    const alterado = Buffer.from(datos, "base64");
    alterado[0] ^= 0xff;
    expect(() => descifrar([v, iv, tag, alterado.toString("base64")].join(":"), CLAVE_PRUEBA)).toThrow();
  });

  it("rechaza formatos desconocidos (p. ej. un token en texto plano)", () => {
    expect(() => descifrar("plano:IGAAT", CLAVE_PRUEBA)).toThrow(/Formato/);
  });

  it("acepta ENCRYPTION_KEY en base64 o hex de 32 bytes", () => {
    const bytes = Buffer.alloc(32, 9);
    expect(leerClave(bytes.toString("base64")).equals(bytes)).toBe(true);
    expect(leerClave(bytes.toString("hex")).equals(bytes)).toBe(true);
  });

  it("rechaza claves ausentes o de largo incorrecto", () => {
    expect(() => leerClave(undefined)).toThrow(/ENCRYPTION_KEY/);
    expect(() => leerClave(Buffer.alloc(16).toString("base64"))).toThrow(/32 bytes/);
  });
});
