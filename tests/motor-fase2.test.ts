import { describe, expect, it, vi } from "vitest";
import { crearAlertador } from "@/lib/alertas";
import { extraerComentarios } from "@/lib/instagram/webhook";
import { ErrorApiInstagram } from "@/lib/instagram/tipos";
import { clasificarError, ESPERAS_REINTENTO_MIN } from "@/lib/motor/errores";
import { contieneAlguna, contienePalabraClave, normalizarFlexible, separarPalabrasClave } from "@/lib/motor/normalizar";
import { elegirRespuestaPublica } from "@/lib/motor/plantilla";
import { procesarComentario, VENTANA_PRIVATE_REPLY_MS } from "@/lib/motor/procesar-comentario";
import { buscarRegla } from "@/lib/motor/reglas";
import { procesarEventos } from "@/lib/procesar";
import { procesarCola } from "@/lib/tareas/revisar-pendientes";
import { reintentarComentario } from "@/lib/tareas/reintentar";
import { contextoPrueba } from "./fixtures/contexto";
import { cambioComentario, cuenta, payloadComentarios, regla } from "./fixtures/payloads";

const MIN = 60_000;

describe("coincidencia flexible de palabras clave", () => {
  it.each([
    ["PIEE", "pie"],
    ["Pieeeee!!! 🔥🔥", "pie"],
    ["quiero el PIE porfa 🙏", "pie"],
    ["#pie", "pie"],
    ["¿me pasas la GUÍAAA?", "guia"],
    ["pizzzzza", "pizza"],
    ["fulllll", "full"],
    ["Quiero el CURSO   GRATIIIS ya", "curso gratis"],
    ["pie.", "pie"],
    ["(pie)", "pie"],
  ])("%j coincide con %j", (texto, clave) => {
    expect(contienePalabraClave(texto, clave)).toBe(true);
  });

  it.each([
    ["información", "info"],
    ["pero no", "perro"],
    ["piel", "pie"],
    ["guiaron", "guia"],
    ["", "pie"],
  ])("%j NO coincide con %j", (texto, clave) => {
    expect(contienePalabraClave(texto, clave)).toBe(false);
  });

  it("normalizarFlexible es simétrico (palabra clave y comentario igual)", () => {
    expect(normalizarFlexible("PIEE")).toBe(normalizarFlexible("pie"));
    expect(normalizarFlexible("perro")).not.toBe(normalizarFlexible("pero"));
  });

  it("sinónimos: basta con cualquiera", () => {
    expect(contieneAlguna("mándame el pay", ["pie", "pay", "receta"])).toBe(true);
    expect(contieneAlguna("hola", ["pie", "pay"])).toBe(false);
  });

  it("separarPalabrasClave quita vacíos y repetidos (normalizados)", () => {
    expect(separarPalabrasClave("pie, PIEE,  pay ; ,receta\nPáy")).toEqual(["pie", "pay", "receta"]);
  });

  it("buscarRegla usa los sinónimos", () => {
    const r = regla({ id: 7, palabra_clave: "pie", palabras_clave: ["pie", "receta"] });
    expect(buscarRegla([r], "pásame la RECETAAA", null)?.id).toBe(7);
  });
});

describe("variantes de respuesta pública", () => {
  const r = { respuesta_publica: "a", respuestas_publicas: ["a", "b", "c"] };
  it("elige según el número al azar", () => {
    expect(elegirRespuestaPublica(r, () => 0)).toBe("a");
    expect(elegirRespuestaPublica(r, () => 0.5)).toBe("b");
    expect(elegirRespuestaPublica(r, () => 0.9999)).toBe("c");
  });
  it("sin variantes usa respuesta_publica; sin nada, null", () => {
    expect(elegirRespuestaPublica({ respuesta_publica: "solo", respuestas_publicas: [] }, Math.random)).toBe("solo");
    expect(elegirRespuestaPublica({ respuesta_publica: null, respuestas_publicas: [] }, Math.random)).toBeNull();
  });
  it("el motor publica la variante elegida", async () => {
    const p = contextoPrueba({ reglas: [regla({ respuestas_publicas: ["Uno {username}", "Dos {username}"] })] });
    const [evento] = extraerComentarios(payloadComentarios());
    await procesarComentario(evento, { repo: p.repo, cliente: p.clienteDe(1), cuenta: p.repo.cuentas[0], aleatorio: () => 0.7 });
    expect(p.clienteDe(1).responderComentario).toHaveBeenCalledWith(expect.objectContaining({ texto: "Dos ana.lopez" }));
  });
});

describe("deduplicación", () => {
  it("el mismo webhook dos veces solo manda un DM (comment_id)", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const p = contextoPrueba();
    const eventos = { comentarios: extraerComentarios(payloadComentarios()), mensajes: [] };
    await procesarEventos(eventos, p.ctx);
    await procesarEventos(eventos, p.ctx);
    expect(p.clienteDe(1).enviarPrivateReply).toHaveBeenCalledTimes(1);
  });

  it("no repetir: la misma persona en otro comentario no recibe la regla otra vez", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const p = contextoPrueba();
    await procesarEventos({ comentarios: extraerComentarios(payloadComentarios([cambioComentario({ commentId: "c-1" })])), mensajes: [] }, p.ctx);
    await procesarEventos({ comentarios: extraerComentarios(payloadComentarios([cambioComentario({ commentId: "c-2" })])), mensajes: [] }, p.ctx);
    expect(p.clienteDe(1).enviarPrivateReply).toHaveBeenCalledTimes(1);
    expect(p.repo.comentarios.get("c-2")?.resultado).toBe("repetido");
  });

  it("no repetir desactivado: sí se le manda otra vez; y otra persona siempre la recibe", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const p = contextoPrueba({ reglas: [regla({ no_repetir: false })] });
    for (const id of ["c-1", "c-2"]) {
      await procesarEventos({ comentarios: extraerComentarios(payloadComentarios([cambioComentario({ commentId: id })])), mensajes: [] }, p.ctx);
    }
    expect(p.clienteDe(1).enviarPrivateReply).toHaveBeenCalledTimes(2);

    const q = contextoPrueba();
    await procesarEventos({ comentarios: extraerComentarios(payloadComentarios([cambioComentario({ commentId: "c-1", autorId: "u1" })])), mensajes: [] }, q.ctx);
    await procesarEventos({ comentarios: extraerComentarios(payloadComentarios([cambioComentario({ commentId: "c-2", autorId: "u2" })])), mensajes: [] }, q.ctx);
    expect(q.clienteDe(1).enviarPrivateReply).toHaveBeenCalledTimes(2);
  });

  it("un DM que falló no cuenta como recibido para no repetir", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const p = contextoPrueba();
    p.clienteDe(1).enviarPrivateReply.mockRejectedValueOnce(new ErrorApiInstagram("nope", 400, 100));
    for (const id of ["c-1", "c-2"]) {
      await procesarEventos({ comentarios: extraerComentarios(payloadComentarios([cambioComentario({ commentId: id })])), mensajes: [] }, p.ctx);
    }
    expect(p.repo.comentarios.get("c-2")?.resultado).toBe("enviado");
  });
});

describe("clasificarError", () => {
  it.each([
    [new ErrorApiInstagram("rate", 400, 4), "temporal"],
    [new ErrorApiInstagram("rate", 400, 613), "temporal"],
    [new ErrorApiInstagram("tmp", 500, 2), "temporal"],
    [new ErrorApiInstagram("429", 429), "temporal"],
    [new ErrorApiInstagram("token", 400, 190), "token"],
    [new ErrorApiInstagram("auth", 401), "token"],
    [new ErrorApiInstagram("timeout", 0), "incierto"],
    [new ErrorApiInstagram("bad gateway", 502), "incierto"],
    [new Error("raro"), "incierto"],
    [new ErrorApiInstagram("permiso", 403, 10), "definitivo"],
    [new ErrorApiInstagram("param", 400, 100), "definitivo"],
  ])("%s → %s", (error, tipo) => {
    expect(clasificarError(error)).toBe(tipo);
  });
});

describe("cola de reintentos", () => {
  async function comentar(p: ReturnType<typeof contextoPrueba>, commentId = "c-1") {
    const [evento] = extraerComentarios(payloadComentarios([cambioComentario({ commentId })], Math.floor(p.ctx.ahora().getTime() / 1000)));
    return procesarComentario(evento, { repo: p.repo, cliente: p.clienteDe(1), cuenta: p.repo.cuentas[0], alertar: p.ctx.alertar, ahora: p.ctx.ahora });
  }

  it("error temporal → a la cola con espera; la cola lo manda cuando toca, una sola vez", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const p = contextoPrueba();
    p.clienteDe(1).enviarPrivateReply.mockRejectedValueOnce(new ErrorApiInstagram("límite", 400, 4));
    const r = await comentar(p);
    expect(r.tipo).toBe("reintentar");
    expect(p.repo.comentarios.get("c-1")?.resultado).toBe("reintentar");
    expect(p.alertas).toEqual([]); // no se alerta mientras se va a reintentar

    // Antes de la espera no se toca.
    p.avanzar(1 * MIN);
    expect(await procesarCola(p.ctx)).toEqual([]);
    p.avanzar(ESPERAS_REINTENTO_MIN[0] * MIN);
    const [res] = await procesarCola(p.ctx);
    expect(res).toMatchObject({ accion: "reintentado", resultado: "enviado" });
    expect(p.repo.comentarios.get("c-1")?.resultado).toBe("enviado");
    expect(p.repo.envios.map((e) => [e.estado, e.intento])).toEqual([["error", 1], ["enviado", 2]]);
    // Otra corrida no hace nada.
    p.avanzar(60 * MIN);
    expect(await procesarCola(p.ctx)).toEqual([]);
    expect(p.clienteDe(1).enviarPrivateReply).toHaveBeenCalledTimes(2);
  });

  it("se agotan los reintentos → error y alerta", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    const p = contextoPrueba();
    p.clienteDe(1).enviarPrivateReply.mockRejectedValue(new ErrorApiInstagram("temporal", 500, 2));
    await comentar(p);
    for (const espera of ESPERAS_REINTENTO_MIN) {
      p.avanzar(espera * MIN);
      await procesarCola(p.ctx);
    }
    expect(p.repo.comentarios.get("c-1")?.resultado).toBe("error");
    expect(p.repo.envios).toHaveLength(ESPERAS_REINTENTO_MIN.length + 1);
    expect(p.alertas.map((a) => a.tipo)).toEqual(["envio_fallido"]);
    expect(p.alertas[0].mensaje).toContain("Se agotaron los reintentos");
  });

  it("sin respuesta de Meta (incierto) no se reintenta solo: puede que haya llegado", async () => {
    const p = contextoPrueba();
    p.clienteDe(1).enviarPrivateReply.mockRejectedValueOnce(new ErrorApiInstagram("timeout", 0));
    expect((await comentar(p)).tipo).toBe("error");
    expect(p.repo.comentarios.get("c-1")?.resultado).toBe("error");
    expect(p.alertas[0].mensaje).toContain("puede que sí haya llegado");
  });

  it("no reintenta pasado el límite de 7 días", async () => {
    const p = contextoPrueba();
    const [evento] = extraerComentarios(payloadComentarios([cambioComentario()], Math.floor((p.ctx.ahora().getTime() - VENTANA_PRIVATE_REPLY_MS + MIN) / 1000)));
    p.clienteDe(1).enviarPrivateReply.mockRejectedValueOnce(new ErrorApiInstagram("límite", 400, 4));
    const r = await procesarComentario(evento, { repo: p.repo, cliente: p.clienteDe(1), cuenta: p.repo.cuentas[0], alertar: p.ctx.alertar, ahora: p.ctx.ahora });
    expect(r.tipo).toBe("error");
  });

  it("límite de uso: deja de mandar a esa cuenta en esa corrida", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const p = contextoPrueba({ reglas: [regla({ no_repetir: false })] });
    const cliente = p.clienteDe(1);
    cliente.enviarPrivateReply.mockRejectedValue(new ErrorApiInstagram("límite", 400, 4));
    for (const id of ["c-1", "c-2", "c-3"]) await comentar(p, id);
    p.avanzar(ESPERAS_REINTENTO_MIN[0] * MIN);
    const r = await procesarCola(p.ctx);
    expect(r.map((x) => x.accion)).toEqual(["reintentado", "en_espera", "en_espera"]);
    expect(cliente.enviarPrivateReply).toHaveBeenCalledTimes(4);
  });

  it("REINTENTOS_POR_CORRIDA limita los envíos por cuenta", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("REINTENTOS_POR_CORRIDA", "2");
    const p = contextoPrueba({ reglas: [regla({ no_repetir: false })] });
    p.clienteDe(1).enviarPrivateReply.mockRejectedValueOnce(new ErrorApiInstagram("x", 500, 2))
      .mockRejectedValueOnce(new ErrorApiInstagram("x", 500, 2))
      .mockRejectedValueOnce(new ErrorApiInstagram("x", 500, 2));
    for (const id of ["c-1", "c-2", "c-3"]) await comentar(p, id);
    p.avanzar(ESPERAS_REINTENTO_MIN[0] * MIN);
    const r = await procesarCola(p.ctx);
    expect(r.map((x) => x.accion)).toEqual(["reintentado", "reintentado", "en_espera"]);
    vi.unstubAllEnvs();
  });
});

describe("botón Reintentar", () => {
  it("reintenta un error y nunca manda dos veces", async () => {
    const p = contextoPrueba();
    p.clienteDe(1).enviarPrivateReply.mockRejectedValueOnce(new ErrorApiInstagram("permiso", 403, 10));
    const [evento] = extraerComentarios(payloadComentarios([cambioComentario({ commentId: "c-1" })], Math.floor(p.ctx.ahora().getTime() / 1000)));
    await procesarComentario(evento, { repo: p.repo, cliente: p.clienteDe(1), cuenta: p.repo.cuentas[0], ahora: p.ctx.ahora });
    expect(await reintentarComentario(p.ctx, 1, "c-1")).toBe("enviado");
    expect(await reintentarComentario(p.ctx, 1, "c-1")).toBe("ya_enviado");
    expect(p.clienteDe(1).enviarPrivateReply).toHaveBeenCalledTimes(2);
  });

  it("no reintenta comentarios de otra cuenta ni de hace más de 7 días", async () => {
    const p = contextoPrueba({ cuentas: [cuenta(), cuenta({ id: 2, ig_user_id: "otra" })] });
    p.clienteDe(1).enviarPrivateReply.mockRejectedValueOnce(new ErrorApiInstagram("permiso", 403, 10));
    const [evento] = extraerComentarios(payloadComentarios([cambioComentario({ commentId: "c-1" })], Math.floor(p.ctx.ahora().getTime() / 1000)));
    await procesarComentario(evento, { repo: p.repo, cliente: p.clienteDe(1), cuenta: p.repo.cuentas[0], ahora: p.ctx.ahora });
    expect(await reintentarComentario(p.ctx, 2, "c-1")).toBe("no_existe");
    p.avanzar(VENTANA_PRIVATE_REPLY_MS + MIN);
    expect(await reintentarComentario(p.ctx, 1, "c-1")).toBe("expirado");
  });
});

describe("alerta de token", () => {
  it("token inválido: alerta una vez cada 6 h y se limpia al volver a funcionar", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const p = contextoPrueba({ reglas: [regla({ no_repetir: false })] });
    const cliente = p.clienteDe(1);
    cliente.enviarPrivateReply.mockRejectedValue(new ErrorApiInstagram("Invalid OAuth access token", 400, 190));
    const comentar = (id: string) =>
      procesarEventos({ comentarios: extraerComentarios(payloadComentarios([cambioComentario({ commentId: id })], Math.floor(p.ctx.ahora().getTime() / 1000))), mensajes: [] }, p.ctx);
    await comentar("c-1");
    await comentar("c-2");
    expect(p.alertas.map((a) => a.tipo)).toEqual(["token_invalido"]);
    expect(p.repo.cuentas[0].token_error).toContain("Invalid OAuth");
    p.avanzar(6 * 60 * MIN);
    await comentar("c-3");
    expect(p.alertas.map((a) => a.tipo)).toEqual(["token_invalido", "token_invalido"]);
    cliente.enviarPrivateReply.mockResolvedValue({ messageId: "ok", recipientId: null });
    await comentar("c-4");
    expect(p.repo.cuentas[0].token_error).toBeNull();
  });
});

describe("canales de alerta", () => {
  it("manda al webhook, a Telegram y por correo (Resend) a la vez", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
    const alertar = crearAlertador({
      url: "https://n8n.test/alertas",
      telegram: { token: "123:abc", chatId: "42" },
      email: { apiKey: "re_x", para: "yo@ejemplo.test, otro@ejemplo.test", de: "Bot <bot@ejemplo.test>" },
      fetch: fetch as unknown as typeof globalThis.fetch,
      ahora: () => new Date("2026-12-20T00:00:00Z"),
    });
    await alertar({ tipo: "envio_fallido", cuenta: "Mi cuenta", mensaje: "falló" });
    const urls = fetch.mock.calls.map((c) => String((c as unknown[])[0]));
    expect(urls).toEqual(["https://n8n.test/alertas", "https://api.telegram.org/bot123:abc/sendMessage", "https://api.resend.com/emails"]);
    const correo = JSON.parse(String(((fetch.mock.calls[2] as unknown[])[1] as RequestInit).body));
    expect(correo).toMatchObject({ to: ["yo@ejemplo.test", "otro@ejemplo.test"], subject: "[ManyChat propio] Envío fallido · Mi cuenta" });
    const tg = JSON.parse(String(((fetch.mock.calls[1] as unknown[])[1] as RequestInit).body));
    expect(tg).toMatchObject({ chat_id: "42" });
    expect(tg.text).toContain("falló");
  });

  it("un canal que falla no rompe los demás ni lanza", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi.fn().mockRejectedValueOnce(new Error("caído")).mockResolvedValue(new Response("{}"));
    const alertar = crearAlertador({ url: "https://n8n.test/a", telegram: { token: "t", chatId: "c" }, fetch });
    await expect(alertar({ tipo: "n8n_fallo", cuenta: null, mensaje: "x" })).resolves.toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
