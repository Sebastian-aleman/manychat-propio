import { afterEach, describe, expect, it, vi } from "vitest";
import { crearAlertador } from "@/lib/alertas";
import { cifrar } from "@/lib/cifrado";
import { ErrorApiInstagram } from "@/lib/instagram/tipos";
import { procesarComentarios } from "@/lib/motor/procesar-comentario";
import { revisarTokens } from "@/lib/tareas/revisar-tokens";
import { contextoPrueba } from "./fixtures/contexto";
import { CLAVE_PRUEBA, cuenta } from "./fixtures/payloads";
import { extraerComentarios } from "@/lib/instagram/webhook";
import { payloadComentarios } from "./fixtures/payloads";

const DIA = 24 * 3600 * 1000;

afterEach(() => vi.restoreAllMocks());

describe("crearAlertador", () => {
  it("hace POST a ALERTA_WEBHOOK_URL con {tipo, cuenta, mensaje, fecha}", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = vi.fn<typeof fetch>(async () => new Response("ok"));
    const alertar = crearAlertador({ url: "https://n8n.test/alertas", fetch: f, ahora: () => new Date("2026-12-11T10:00:00Z") });

    await alertar({ tipo: "envio_fallido", cuenta: "Mi cuenta", mensaje: "falló" });

    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://n8n.test/alertas");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual({
      tipo: "envio_fallido",
      cuenta: "Mi cuenta",
      mensaje: "falló",
      fecha: "2026-12-11T10:00:00.000Z",
    });
  });

  it("sin URL configurada solo deja log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = vi.fn<typeof fetch>();
    await crearAlertador({ fetch: f })({ tipo: "token_por_vencer", cuenta: null, mensaje: "ojo" });
    expect(f).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("token_por_vencer"));
  });

  it("si el POST falla no lanza", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const f = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(crearAlertador({ url: "https://x.test", fetch: f })({ tipo: "n8n_fallo", cuenta: null, mensaje: "x" })).resolves.toBeUndefined();
  });
});

describe("alertas del token", () => {
  it("alerta si al token le quedan menos de 10 días", async () => {
    const p = contextoPrueba();
    p.repo.cuentas[0] = cuenta({
      token_cifrado: cifrar("t", CLAVE_PRUEBA),
      token_expira: new Date(p.ctx.ahora().getTime() + 5 * DIA).toISOString(),
    });
    const [r] = await revisarTokens(p.ctx);
    expect(r).toMatchObject({ dias_restantes: 5 });
    expect(p.alertas).toEqual([expect.objectContaining({ tipo: "token_por_vencer", mensaje: expect.stringContaining("5 día") })]);
  });

  it("alerta si el token ya venció", async () => {
    const p = contextoPrueba();
    p.repo.cuentas[0] = cuenta({
      token_cifrado: cifrar("t", CLAVE_PRUEBA),
      token_expira: new Date(p.ctx.ahora().getTime() - DIA).toISOString(),
    });
    await revisarTokens(p.ctx);
    expect(p.alertas).toEqual([expect.objectContaining({ tipo: "token_por_vencer", mensaje: expect.stringContaining("venció") })]);
  });

  it("no alerta si al token le quedan más de 10 días", async () => {
    const p = contextoPrueba();
    p.repo.cuentas[0] = cuenta({
      token_cifrado: cifrar("t", CLAVE_PRUEBA),
      token_expira: new Date(p.ctx.ahora().getTime() + 30 * DIA).toISOString(),
    });
    await revisarTokens(p.ctx);
    expect(p.alertas).toEqual([]);
  });
});

describe("alerta de envío fallido", () => {
  it("se alerta cuando falla el DM de un comentario", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const p = contextoPrueba();
    const cliente = p.clienteDe(1);
    cliente.enviarPrivateReply.mockRejectedValueOnce(new ErrorApiInstagram("boom", 500));
    await procesarComentarios(extraerComentarios(payloadComentarios()), {
      repo: p.repo,
      cliente,
      cuenta: p.repo.cuentas[0],
      alertar: p.ctx.alertar,
      ahora: p.ctx.ahora,
    });
    expect(p.alertas).toEqual([expect.objectContaining({ tipo: "envio_fallido", cuenta: "Mi cuenta" })]);
  });
});
