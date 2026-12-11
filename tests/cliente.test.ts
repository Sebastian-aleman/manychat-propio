import { afterEach, describe, expect, it, vi } from "vitest";
import { crearClienteInstagram } from "@/lib/instagram/client";
import { ErrorApiInstagram } from "@/lib/instagram/tipos";
import { configInstagram } from "@/lib/config";

function fetchFalso(status: number, cuerpo: unknown) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(cuerpo), { status }));
}

function cliente(f: typeof fetch, version = "v24.0") {
  return crearClienteInstagram({
    apiBaseUrl: "https://graph.facebook.com",
    apiVersion: version,
    obtenerToken: async () => "TOKEN-PRUEBA",
    fetch: f,
  });
}

afterEach(() => vi.unstubAllEnvs());

describe("cliente de Instagram", () => {
  it("private reply: POST /{IG_ID}/messages con recipient.comment_id y la versión configurada", async () => {
    const f = fetchFalso(200, { recipient_id: "999", message_id: "mid.1" });
    const r = await cliente(f, "v99.0").enviarPrivateReply({ igUserId: "178", commentId: "c-1", texto: "hola" });

    expect(r).toEqual({ messageId: "mid.1", recipientId: "999" });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://graph.facebook.com/v99.0/178/messages");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer TOKEN-PRUEBA");
    expect(JSON.parse(init?.body as string)).toEqual({ recipient: { comment_id: "c-1" }, message: { text: "hola" } });
  });

  it("respuesta pública: POST /{comment_id}/replies con message", async () => {
    const f = fetchFalso(200, { id: "r-1" });
    const r = await cliente(f).responderComentario({ commentId: "c-1", texto: "¡listo!" });

    expect(r).toEqual({ id: "r-1" });
    expect(f.mock.calls[0][0]).toBe("https://graph.facebook.com/v24.0/c-1/replies");
    expect(JSON.parse(f.mock.calls[0][1]?.body as string)).toEqual({ message: "¡listo!" });
  });

  it("convierte el error de Graph API en ErrorApiInstagram", async () => {
    const f = fetchFalso(400, {
      error: { message: "Invalid OAuth access token", type: "OAuthException", code: 190, fbtrace_id: "abc" },
    });
    const promesa = cliente(f).enviarPrivateReply({ igUserId: "1", commentId: "2", texto: "x" });

    await expect(promesa).rejects.toBeInstanceOf(ErrorApiInstagram);
    await expect(promesa).rejects.toMatchObject({ status: 400, codigo: 190, message: "Invalid OAuth access token" });
  });

  it("error de red → ErrorApiInstagram con status 0", async () => {
    const f = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(cliente(f).responderComentario({ commentId: "c", texto: "x" })).rejects.toMatchObject({
      status: 0,
    });
  });

  it("el host por defecto es graph.facebook.com (Unified Login) y se puede cambiar con IG_API_BASE_URL", () => {
    vi.stubEnv("IG_API_VERSION", "v24.0");
    vi.stubEnv("IG_API_BASE_URL", "");
    expect(configInstagram().apiBaseUrl).toBe("https://graph.facebook.com");
    vi.stubEnv("IG_API_BASE_URL", "https://otro.test");
    expect(configInstagram().apiBaseUrl).toBe("https://otro.test");
  });

  it("el cliente ya no expone renovación de token (no existe en Unified Login)", () => {
    expect("refrescarToken" in cliente(fetchFalso(200, {}))).toBe(false);
  });

  it("la versión de la API sale de IG_API_VERSION", () => {
    vi.stubEnv("IG_API_VERSION", "v24.0");
    expect(configInstagram().apiVersion).toBe("v24.0");
    vi.stubEnv("IG_API_VERSION", "");
    expect(() => configInstagram()).toThrow(/IG_API_VERSION/);
  });
});
