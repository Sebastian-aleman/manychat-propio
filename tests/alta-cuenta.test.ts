import { describe, expect, it, vi } from "vitest";
import { altaCuenta, validarToken, type DbAlta, type FilaCuenta } from "@/lib/alta-cuenta";
import { descifrar } from "@/lib/cifrado";
import { CLAVE_PRUEBA } from "./fixtures/payloads";

const IG = "17841442791281353";
const BASE = { apiBaseUrl: "https://graph.facebook.com", apiVersion: "v24.0" };

function respuesta(status: number, cuerpo: unknown) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(cuerpo), { status }));
}

function dbFalsa(datos: { migrar?: { id: number; token_cifrado: string | null } | null; existente?: { id: number } | null } = {}) {
  const escrituras: Array<{ tipo: "insertar" | "actualizar"; id?: number; fila: FilaCuenta }> = [];
  const db: DbAlta = {
    leerMigrar: async () => datos.migrar ?? null,
    buscarPorIgId: async () => datos.existente ?? null,
    actualizar: async (id, fila) => void escrituras.push({ tipo: "actualizar", id, fila }),
    insertar: async (fila) => void escrituras.push({ tipo: "insertar", fila }),
  };
  return { db, escrituras };
}

describe("validarToken", () => {
  it("GET /{ig_user_id}?fields=id,username con el token en la cabecera", async () => {
    const f = respuesta(200, { id: IG, username: "sebas.pregunta" });
    const r = await validarToken({ ...BASE, igUserId: IG, token: "SUAT", fetch: f });

    expect(r).toEqual({ ok: true, id: IG, username: "sebas.pregunta" });
    const [u, init] = f.mock.calls[0];
    const url = new URL(u as string);
    expect(url.origin + url.pathname).toBe(`https://graph.facebook.com/v24.0/${IG}`);
    expect(url.searchParams.get("fields")).toBe("id,username");
    expect(url.searchParams.has("access_token")).toBe(false);
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer SUAT");
  });

  it("token inválido (190): explica el error e incluye el mensaje de Meta", async () => {
    const f = respuesta(400, { error: { message: "Invalid OAuth access token - Cannot parse access token", code: 190 } });
    const r = await validarToken({ ...BASE, igUserId: IG, token: "malo", fetch: f });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain("Invalid OAuth access token");
      expect(r.error).toContain("código 190");
      expect(r.error).toMatch(/token no es válido/);
    }
  });

  it("ID sin acceso (100): sugiere revisar el ID y los permisos", async () => {
    const f = respuesta(400, { error: { message: "Unsupported get request.", code: 100, error_subcode: 33 } });
    const r = await validarToken({ ...BASE, igUserId: IG, token: "t", fetch: f });
    expect(!r.ok && r.error).toMatch(/100\/33.*instagram_manage_messages/s);
  });

  it("error de red y respuesta sin id", async () => {
    const red = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await validarToken({ ...BASE, igUserId: IG, token: "t", fetch: red })).toMatchObject({ ok: false, error: expect.stringContaining("fetch failed") });
    expect(await validarToken({ ...BASE, igUserId: IG, token: "t", fetch: respuesta(200, {}) })).toMatchObject({ ok: false });
  });

  it("si Meta devuelve otro ID, falla", async () => {
    const r = await validarToken({ ...BASE, igUserId: IG, token: "t", fetch: respuesta(200, { id: "999", username: "otra" }) });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("distinto") });
  });
});

describe("altaCuenta", () => {
  it("token válido: crea la cuenta con el token cifrado, sin caducidad y nombre = username", async () => {
    const { db, escrituras } = dbFalsa();
    const log = vi.fn();
    const r = await altaCuenta(
      { ...BASE, igUserId: IG, token: "SUAT-123", n8nUrl: "https://n8n.test/webhook/x" },
      { db, clave: CLAVE_PRUEBA, fetch: respuesta(200, { id: IG, username: "sebas.pregunta" }), log, ahora: () => new Date("2026-12-11T12:00:00Z") },
    );

    expect(r).toEqual({ ok: true, accion: "creada", igUserId: IG, username: "sebas.pregunta", nombre: "sebas.pregunta" });
    expect(log).toHaveBeenCalledWith(expect.stringContaining("@sebas.pregunta"));
    expect(escrituras).toHaveLength(1);
    const { tipo, fila } = escrituras[0];
    expect(tipo).toBe("insertar");
    expect(fila).toMatchObject({
      ig_user_id: IG,
      nombre: "sebas.pregunta",
      token_expira: null,
      token_actualizado_en: "2026-12-11T12:00:00.000Z",
      activa: true,
      n8n_webhook_url: "https://n8n.test/webhook/x",
    });
    expect(fila.token_cifrado).toMatch(/^v1:/);
    expect(fila.token_cifrado).not.toContain("SUAT-123");
    expect(descifrar(fila.token_cifrado, CLAVE_PRUEBA)).toBe("SUAT-123");
  });

  it("si ya existe, la actualiza; --nombre gana sobre el username", async () => {
    const { db, escrituras } = dbFalsa({ existente: { id: 7 } });
    const r = await altaCuenta(
      { ...BASE, igUserId: IG, token: "t", nombre: "Bot principal", inactiva: true },
      { db, clave: CLAVE_PRUEBA, fetch: respuesta(200, { id: IG, username: "sebas.pregunta" }) },
    );
    expect(r).toMatchObject({ ok: true, accion: "actualizada", nombre: "Bot principal" });
    expect(escrituras[0]).toMatchObject({ tipo: "actualizar", id: 7, fila: { nombre: "Bot principal", activa: false } });
    expect(escrituras[0].fila).not.toHaveProperty("n8n_webhook_url");
  });

  it("token inválido: explica el error y NO guarda nada", async () => {
    const { db, escrituras } = dbFalsa({ existente: { id: 7 } });
    const r = await altaCuenta(
      { ...BASE, igUserId: IG, token: "malo" },
      { db, clave: CLAVE_PRUEBA, fetch: respuesta(400, { error: { message: "Invalid OAuth access token", code: 190 } }) },
    );
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("No se guardó nada") });
    expect(!r.ok && r.error).toContain("Invalid OAuth access token");
    expect(escrituras).toEqual([]);
  });

  it("sin --ig-user-id o no numérico: error sin llamar a Meta ni guardar", async () => {
    const { db, escrituras } = dbFalsa();
    const f = respuesta(200, {});
    expect(await altaCuenta({ ...BASE, token: "t" }, { db, clave: CLAVE_PRUEBA, fetch: f })).toMatchObject({ ok: false, error: expect.stringContaining("--ig-user-id") });
    expect(await altaCuenta({ ...BASE, igUserId: "../me", token: "t" }, { db, clave: CLAVE_PRUEBA, fetch: f })).toMatchObject({ ok: false });
    expect(f).not.toHaveBeenCalled();
    expect(escrituras).toEqual([]);
  });

  it("sin token y sin cuenta MIGRAR: error sin guardar", async () => {
    const { db, escrituras } = dbFalsa();
    const r = await altaCuenta({ ...BASE, igUserId: IG }, { db, clave: CLAVE_PRUEBA, fetch: respuesta(200, { id: IG }) });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("IG_ACCESS_TOKEN") });
    expect(escrituras).toEqual([]);
  });

  it("reclama la cuenta MIGRAR usando su token plano, validado y cifrado", async () => {
    const { db, escrituras } = dbFalsa({ migrar: { id: 3, token_cifrado: "plano:VIEJO" } });
    const f = respuesta(200, { id: IG, username: "sebas.pregunta" });
    const r = await altaCuenta({ ...BASE, igUserId: IG }, { db, clave: CLAVE_PRUEBA, fetch: f });

    expect(r).toMatchObject({ ok: true, accion: "actualizada" });
    expect((f.mock.calls[0][1]?.headers as Record<string, string>).authorization).toBe("Bearer VIEJO");
    expect(escrituras[0]).toMatchObject({ tipo: "actualizar", id: 3 });
    expect(descifrar(escrituras[0].fila.token_cifrado, CLAVE_PRUEBA)).toBe("VIEJO");
  });
});
