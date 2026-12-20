import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { descifrar } from "@/lib/cifrado";
import { procesarMensaje, type DependenciasChatbot } from "@/lib/chatbot/procesar-mensaje";
import { responderDesdePanel } from "@/lib/chatbot/responder-manual";
import { estadoValido, guardarCuentasConectadas, nuevoEstado, type DbCuentasLogin } from "@/lib/conectar-cuentas";
import { leerCuenta } from "@/lib/formulario-cuenta";
import { crearClienteInstagram, crearClienteOAuth, urlLoginFacebook } from "@/lib/instagram/client";
import { ErrorApiInstagram } from "@/lib/instagram/tipos";
import { extraerMensajes } from "@/lib/instagram/webhook";
import { contextoPrueba } from "./fixtures/contexto";
import { CLAVE_PRUEBA, cuenta, itemMensaje, payloadMensajes } from "./fixtures/payloads";

const H = 3600 * 1000;
let p: ReturnType<typeof contextoPrueba>;

function deps(): DependenciasChatbot {
  return {
    repo: p.repo,
    cliente: p.clienteDe(1),
    cuenta: p.repo.cuentas[0],
    n8n: p.n8n,
    alertar: p.ctx.alertar,
    ahora: p.ctx.ahora,
    pausaBotHoras: 12,
    esperaEcoMs: 0,
  };
}
const recibir = (o: Parameters<typeof itemMensaje>[0] = {}) =>
  procesarMensaje(extraerMensajes(payloadMensajes([itemMensaje({ timestamp: p.ctx.ahora().getTime(), ...o })]))[0], deps());

beforeEach(() => {
  p = contextoPrueba();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("perfil de quien escribe", () => {
  it("guarda @usuario, nombre, foto y si te sigue; no lo vuelve a pedir en 24 h", async () => {
    await recibir();
    expect(p.repo.conversaciones[0]).toMatchObject({
      username: "ana.lopez",
      nombre: "Ana López",
      foto_url: "https://cdn.test/ana.jpg",
      sigue_cuenta: true,
    });
    await recibir();
    expect(p.clienteDe(1).obtenerPerfil).toHaveBeenCalledTimes(1);
    p.avanzar(25 * H);
    await recibir();
    expect(p.clienteDe(1).obtenerPerfil).toHaveBeenCalledTimes(2);
  });

  it("si Meta no da el perfil, el bot responde igual", async () => {
    p.clienteDe(1).obtenerPerfil.mockRejectedValueOnce(new ErrorApiInstagram("no", 400, 100));
    expect((await recibir()).tipo).toBe("respondido");
    expect(p.repo.conversaciones[0].username).toBeNull();
  });

  it("el cliente pide GET /{igsid}?fields=name,username,profile_pic,is_user_follow_business", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ username: "ana", name: "Ana", profile_pic: "https://x/y.jpg", is_user_follow_business: false })));
    const c = crearClienteInstagram({ apiBaseUrl: "https://graph.facebook.com", apiVersion: "v1.0", obtenerToken: async () => "tok", fetch });
    expect(await c.obtenerPerfil({ igsid: "123" })).toEqual({ username: "ana", nombre: "Ana", foto: "https://x/y.jpg", sigueCuenta: false });
    const url = new URL(String((fetch.mock.calls[0] as unknown[])[0]));
    expect(url.pathname).toBe("/v1.0/123");
    expect(url.searchParams.get("fields")).toBe("name,username,profile_pic,is_user_follow_business");
  });
});

describe("pausa configurable por cuenta", () => {
  it("al contestar desde Instagram se pausa las horas de la cuenta", async () => {
    p.repo.cuentas[0].pausa_bot_horas = 3;
    await recibir();
    const r = await recibir({ eco: true, mid: "mid.mio", texto: "te contesto yo" });
    expect(r).toEqual({ tipo: "respuesta_manual", pausadoHasta: new Date(p.ctx.ahora().getTime() + 3 * H).toISOString() });
  });
});

describe("responder desde el panel", () => {
  const manual = (texto: string, conv = 1) =>
    responderDesdePanel({ repo: p.repo, cliente: p.clienteDe(1), cuenta: p.repo.cuentas[0], pausaBotHoras: 12, ahora: p.ctx.ahora }, conv, texto);

  it("dentro de las 24 h: envía, guarda el mensaje y pausa el bot", async () => {
    await recibir();
    const r = await manual("Hola, soy yo");
    expect(r).toEqual({ ok: true, pausadoHasta: new Date(p.ctx.ahora().getTime() + 12 * H).toISOString() });
    expect(p.clienteDe(1).enviarMensaje).toHaveBeenLastCalledWith({ igUserId: p.repo.cuentas[0].ig_user_id, recipientId: "IGSID-ANA", texto: "Hola, soy yo" });
    const m = p.repo.mensajes.at(-1)!;
    expect(m).toMatchObject({ origen: "panel", estado: "enviado", texto: "Hola, soy yo" });
    // Su eco no se toma como respuesta desde Instagram (no vuelve a pausar ni se duplica).
    expect(await recibir({ eco: true, mid: m.mid!, texto: "Hola, soy yo" })).toEqual({ tipo: "eco_propio" });
    // Y el siguiente mensaje de la persona no lo contesta el bot.
    expect(await recibir({ texto: "ok" })).toMatchObject({ tipo: "sin_respuesta", motivo: "bot_pausado" });
  });

  it("fuera de las 24 h no envía (regla de Meta)", async () => {
    await recibir();
    p.avanzar(25 * H);
    const r = await manual("¿sigues ahí?");
    expect(r.ok).toBe(false);
    expect(p.clienteDe(1).enviarMensaje).toHaveBeenCalledTimes(1); // solo la respuesta del bot
  });

  it("conversación de otra cuenta, texto vacío o error de Meta", async () => {
    await recibir();
    expect((await manual("  ")).ok).toBe(false);
    expect((await manual("hola", 99)).ok).toBe(false);
    p.clienteDe(1).enviarMensaje.mockRejectedValueOnce(new ErrorApiInstagram("fuera de ventana", 400, 10));
    const r = await manual("hola");
    expect(r).toMatchObject({ ok: false });
    expect(p.repo.mensajes.at(-1)).toMatchObject({ origen: "panel", estado: "error" });
  });
});

describe("conectar cuentas con Facebook Login", () => {
  it("URL del login: con scopes o con config_id de Facebook Login for Business", () => {
    const base = { apiVersion: "v1.0", appId: "123", redirectUri: "https://app.test/api/meta/callback", state: "abc" };
    const conScopes = new URL(urlLoginFacebook(base));
    expect(conScopes.origin + conScopes.pathname).toBe("https://www.facebook.com/v1.0/dialog/oauth");
    expect(conScopes.searchParams.get("scope")).toContain("instagram_manage_messages");
    expect(conScopes.searchParams.get("state")).toBe("abc");
    const conConfig = new URL(urlLoginFacebook({ ...base, configId: "999" }));
    expect(conConfig.searchParams.get("config_id")).toBe("999");
    expect(conConfig.searchParams.has("scope")).toBe(false);
  });

  it("canjea el code por un token largo y lista solo las páginas con Instagram", async () => {
    const fetch = vi.fn(async (url: string) => {
      const u = new URL(url);
      if (u.pathname.endsWith("/oauth/access_token")) {
        return new Response(JSON.stringify({ access_token: u.searchParams.has("code") ? "corto" : "largo" }));
      }
      expect(u.searchParams.get("access_token")).toBe("largo");
      return new Response(
        JSON.stringify({
          data: [
            { id: "p1", name: "Página 1", access_token: "tok-p1", instagram_business_account: { id: "ig1", username: "mi.cuenta" } },
            { id: "p2", name: "Sin IG", access_token: "tok-p2" },
          ],
        }),
      );
    });
    const o = crearClienteOAuth({ apiBaseUrl: "https://graph.facebook.com", apiVersion: "v1.0", appId: "a", appSecret: "s", fetch: fetch as never });
    const token = await o.canjearCodigo("CODE", "https://app.test/api/meta/callback");
    expect(token).toBe("largo");
    expect(await o.cuentasDeInstagram(token)).toEqual([{ pageId: "p1", pageNombre: "Página 1", pageToken: "tok-p1", igUserId: "ig1", username: "mi.cuenta" }]);
  });

  it("guarda las cuentas con el token cifrado y conserva lo demás de las que ya existían", async () => {
    const filas: Array<Record<string, unknown> & { id: number }> = [{ id: 1, ig_user_id: "ig1", nombre: "Mía", n8n_webhook_url: "https://n8n/x", activa: false }];
    const db: DbCuentasLogin = {
      buscarPorIgId: async (ig) => filas.find((f) => f.ig_user_id === ig) ?? null,
      insertar: async (f) => void filas.push({ ...f, id: filas.length + 1 }),
      actualizar: async (id, f) => void Object.assign(filas.find((x) => x.id === id)!, f),
    };
    const r = await guardarCuentasConectadas(
      db,
      CLAVE_PRUEBA,
      [
        { pageId: "p1", pageNombre: "P1", pageToken: "tok-1", igUserId: "ig1", username: "mia" },
        { pageId: "p2", pageNombre: "P2", pageToken: "tok-2", igUserId: "ig2", username: "cliente" },
      ],
      new Date("2026-12-20T00:00:00Z"),
    );
    expect(r).toEqual({ creadas: ["@cliente"], actualizadas: ["@mia"] });
    expect(filas[0]).toMatchObject({ nombre: "Mía", n8n_webhook_url: "https://n8n/x", activa: false, conectada_con: "facebook_login", token_expira: null });
    expect(filas[0].token_cifrado).not.toContain("tok-1");
    expect(descifrar(String(filas[0].token_cifrado), CLAVE_PRUEBA)).toBe("tok-1");
    expect(filas[1]).toMatchObject({ ig_user_id: "ig2", nombre: "@cliente", activa: true });
  });

  it("el state del login se valida contra la cookie", () => {
    const e = nuevoEstado();
    expect(estadoValido(e, e)).toBe(true);
    expect(estadoValido(e, undefined)).toBe(false);
    expect(estadoValido("otro", e)).toBe(false);
    expect(estadoValido(null, e)).toBe(false);
  });
});

describe("formulario de cuenta", () => {
  const f = (o: Record<string, string>) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(o)) fd.set(k, v);
    return fd;
  };
  it("valida nombre, URL https de n8n y horas de pausa", () => {
    expect(leerCuenta(f({ nombre: "Mi cuenta", n8n_webhook_url: "https://n8n.test/w", pausa_bot_horas: "6", activa: "on" }))).toEqual({
      nombre: "Mi cuenta",
      n8n_webhook_url: "https://n8n.test/w",
      pausa_bot_horas: 6,
      activa: true,
    });
    expect(leerCuenta(f({ nombre: "x", n8n_webhook_url: "" }))).toMatchObject({ n8n_webhook_url: null, pausa_bot_horas: null, activa: false });
    expect(leerCuenta(f({ nombre: "" }))).toMatch(/nombre/);
    expect(leerCuenta(f({ nombre: "x", n8n_webhook_url: "http://n8n" }))).toMatch(/https/);
    expect(leerCuenta(f({ nombre: "x", pausa_bot_horas: "0" }))).toMatch(/pausa/);
    expect(leerCuenta(f({ nombre: "x", pausa_bot_horas: "2.5" }))).toMatch(/pausa/);
  });
});

describe("multi-cuenta", () => {
  it("cada cuenta usa sus reglas y su cliente", async () => {
    const { ctx, clienteDe } = contextoPrueba({
      cuentas: [cuenta(), cuenta({ id: 2, ig_user_id: "IG-2", nombre: "Cliente" })],
    });
    const { procesarEventos } = await import("@/lib/procesar");
    const { extraerComentarios } = await import("@/lib/instagram/webhook");
    const { payloadComentarios } = await import("./fixtures/payloads");
    const payload = payloadComentarios();
    payload.entry[0].id = "IG-2";
    await procesarEventos({ comentarios: extraerComentarios(payload), mensajes: [] }, ctx);
    // La regla de prueba es de la cuenta 1: la cuenta 2 no tiene reglas → no se manda nada.
    expect(clienteDe(2).enviarPrivateReply).not.toHaveBeenCalled();
    expect(clienteDe(1).enviarPrivateReply).not.toHaveBeenCalled();
  });
});
