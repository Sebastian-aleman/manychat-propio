import { afterEach, describe, expect, it, vi } from "vitest";
import { crearClienteInstagram } from "@/lib/instagram/client";
import { ErrorApiInstagram } from "@/lib/instagram/tipos";
import { configInstagram } from "@/lib/config";
import { RepositorioMemoria } from "@/lib/db/memoria";
import { renovarTokenCuenta } from "@/lib/token";
import { cifrar, descifrar } from "@/lib/cifrado";
import { CLAVE_PRUEBA, cuenta } from "./fixtures/payloads";
import { clienteMock } from "./fixtures/cliente-mock";

function fetchFalso(status: number, cuerpo: unknown) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(cuerpo), { status }));
}

function cliente(f: typeof fetch, version = "v24.0") {
  return crearClienteInstagram({
    apiBaseUrl: "https://graph.instagram.com",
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
    expect(url).toBe("https://graph.instagram.com/v99.0/178/messages");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer TOKEN-PRUEBA");
    expect(JSON.parse(init?.body as string)).toEqual({ recipient: { comment_id: "c-1" }, message: { text: "hola" } });
  });

  it("respuesta pública: POST /{comment_id}/replies con message", async () => {
    const f = fetchFalso(200, { id: "r-1" });
    const r = await cliente(f).responderComentario({ commentId: "c-1", texto: "¡listo!" });

    expect(r).toEqual({ id: "r-1" });
    expect(f.mock.calls[0][0]).toBe("https://graph.instagram.com/v24.0/c-1/replies");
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

  it("refrescar token: GET /refresh_access_token (sin versión) con grant_type=ig_refresh_token", async () => {
    const f = fetchFalso(200, { access_token: "nuevo", token_type: "bearer", expires_in: 5184000 });
    const r = await cliente(f).refrescarToken("viejo");

    expect(r).toEqual({ accessToken: "nuevo", expiraEnSegundos: 5184000 });
    const url = new URL(f.mock.calls[0][0] as string);
    expect(url.origin + url.pathname).toBe("https://graph.instagram.com/refresh_access_token");
    expect(url.searchParams.get("grant_type")).toBe("ig_refresh_token");
    expect(url.searchParams.get("access_token")).toBe("viejo");
  });

  it("la versión de la API sale de IG_API_VERSION", () => {
    vi.stubEnv("IG_API_VERSION", "v24.0");
    expect(configInstagram().apiVersion).toBe("v24.0");
    vi.stubEnv("IG_API_VERSION", "");
    expect(() => configInstagram()).toThrow(/IG_API_VERSION/);
  });
});

describe("renovarTokenCuenta", () => {
  it("descifra el token, lo renueva y guarda el nuevo cifrado con su vencimiento", async () => {
    const c = cuenta({ token_cifrado: cifrar("token-viejo", CLAVE_PRUEBA) });
    const repo = new RepositorioMemoria({ cuentas: [c] });
    const cli = clienteMock();
    const ahora = new Date("2026-12-11T00:00:00Z");

    const { expiraEn } = await renovarTokenCuenta(c, { repo, cliente: cli, clave: CLAVE_PRUEBA, ahora });

    expect(cli.refrescarToken).toHaveBeenCalledWith("token-viejo");
    expect(expiraEn?.toISOString()).toBe("2027-02-09T00:00:00.000Z"); // +60 días
    expect(c.token_cifrado).not.toContain("token-nuevo");
    expect(descifrar(c.token_cifrado!, CLAVE_PRUEBA)).toBe("token-nuevo");
  });

  it("falla claro si la cuenta no tiene token", async () => {
    const c = cuenta();
    await expect(
      renovarTokenCuenta(c, { repo: new RepositorioMemoria({ cuentas: [c] }), cliente: clienteMock(), clave: CLAVE_PRUEBA }),
    ).rejects.toThrow(/no tiene token/);
  });
});
