import { afterEach, describe, expect, it, vi } from "vitest";
import { crearAlertador } from "@/lib/alertas";
import { cifrar } from "@/lib/cifrado";
import { ErrorApiInstagram } from "@/lib/instagram/tipos";
import { procesarComentarios } from "@/lib/motor/procesar-comentario";
import { estadoToken, revisarTokens, textoEstadoToken } from "@/lib/tareas/revisar-tokens";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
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

describe("tokens sin caducidad (SUAT)", () => {
  it("token_expira null: el cron lo salta, sin alerta y sin llamar a Meta", async () => {
    const p = contextoPrueba();
    p.repo.cuentas[0] = cuenta({ token_cifrado: cifrar("t", CLAVE_PRUEBA), token_expira: null, token_actualizado_en: null });
    const resultados = await revisarTokens(p.ctx);
    expect(resultados).toEqual([{ cuenta: "Mi cuenta", estado: "sin_caducidad", expira_en: null, dias_restantes: null }]);
    expect(p.alertas).toEqual([]);
    const cli = p.clienteDe(1);
    for (const fn of Object.values(cli)) expect(fn).not.toHaveBeenCalled();
  });

  it("con varias cuentas solo alerta la que tiene fecha y vence pronto", async () => {
    const ahora = new Date("2026-12-11T12:00:00Z");
    const p = contextoPrueba({
      ahora,
      cuentas: [
        cuenta({ id: 1, nombre: "SUAT", token_cifrado: cifrar("a", CLAVE_PRUEBA), token_expira: null }),
        cuenta({
          id: 2,
          nombre: "Con fecha",
          ig_user_id: "17841400000000002",
          token_cifrado: cifrar("b", CLAVE_PRUEBA),
          token_expira: new Date(ahora.getTime() + 3 * DIA).toISOString(),
        }),
      ],
    });
    const r = await revisarTokens(p.ctx);
    expect(r.map((x) => x.estado)).toEqual(["sin_caducidad", "por_vencer"]);
    expect(p.alertas).toEqual([expect.objectContaining({ tipo: "token_por_vencer", cuenta: "Con fecha" })]);
  });

  it("estadoToken y el texto del panel: null = No caduca", () => {
    const ahora = new Date("2026-12-11T12:00:00Z");
    expect(estadoToken(null, ahora)).toEqual({ estado: "sin_caducidad", dias: null });
    expect(textoEstadoToken(true, null, ahora)).toEqual({ texto: "No caduca", tono: "verde" });
    expect(textoEstadoToken(false, null, ahora)).toEqual({ texto: "Sin token", tono: "rojo" });
    expect(textoEstadoToken(true, new Date(ahora.getTime() + 3 * DIA).toISOString(), ahora)).toEqual({ texto: "Vence en 3 día(s)", tono: "ambar" });
    expect(textoEstadoToken(true, new Date(ahora.getTime() - DIA).toISOString(), ahora).texto).toBe("Vencido");
    expect(textoEstadoToken(true, new Date(ahora.getTime() + 40 * DIA).toISOString(), ahora).texto).toBe("Vigente (40 días)");
  });

  it("la ruta del cron responde 200 y no alerta con tokens sin caducidad", async () => {
    vi.resetModules();
    vi.stubEnv("CRON_SECRET", "secreto-cron");
    const p = contextoPrueba();
    p.repo.cuentas[0] = cuenta({ token_cifrado: cifrar("t", CLAVE_PRUEBA), token_expira: null });
    vi.doMock("@/lib/dependencias", () => ({ obtenerContexto: () => p.ctx }));
    const { GET } = await import("@/app/api/cron/refrescar-token/route");
    const res = await GET(new Request("https://x.test", { headers: { authorization: "Bearer secreto-cron" } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, cuentas: [{ estado: "sin_caducidad" }] });
    expect(p.alertas).toEqual([]);
    vi.doUnmock("@/lib/dependencias");
    vi.unstubAllEnvs();
  });

  it("vercel.json no programa ningún cron (solo fija la región)", () => {
    const ruta = join(import.meta.dirname, "..", "vercel.json");
    const config = existsSync(ruta) ? JSON.parse(readFileSync(ruta, "utf8")) : {};
    expect(config.crons ?? []).toEqual([]);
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
    expect(r).toMatchObject({ estado: "por_vencer", dias_restantes: 5 });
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
