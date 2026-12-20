import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extraerEmail } from "@/lib/chatbot/reglas-mensaje";
import { armarCsv, celdaCsv } from "@/lib/csv";
import { calcularEstadisticas, diaDe } from "@/lib/estadisticas";
import { leerRegla } from "@/lib/formulario-regla";
import { crearClienteInstagram } from "@/lib/instagram/client";
import { ErrorApiInstagram } from "@/lib/instagram/tipos";
import { extraerComentarios, extraerMensajes } from "@/lib/instagram/webhook";
import { codigoDesde, destinoSeguro, esRobot } from "@/lib/links";
import { armarMensajeDm, leerPayloadKit, linksDeRegla, payloadKit } from "@/lib/motor/plantilla";
import { buscarRegla, buscarReglaMensaje } from "@/lib/motor/reglas";
import { procesarEventos } from "@/lib/procesar";
import { simular } from "@/lib/simulador";
import { revisarChoques } from "@/lib/validar-regla";
import { contextoPrueba } from "./fixtures/contexto";
import { cambioComentario, itemMensaje, payloadComentarios, payloadMensajes, regla } from "./fixtures/payloads";

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const form = (datos: Record<string, string | string[]>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(datos)) for (const x of [v].flat()) fd.append(k, x);
  return fd;
};

describe("links rastreables", () => {
  it("con código y URL pública, {link} y {archivo} van por /r/<codigo>", () => {
    const r = regla({ codigo: "pie", archivo_token: "tok", archivo_nombre: "receta.pdf", mensaje: "Aquí: {link}" });
    expect(linksDeRegla(r, "https://app.test/")).toEqual({ link: "https://app.test/r/pie", archivo: "https://app.test/r/pie/archivo" });
    expect(armarMensajeDm(r, "ana", "https://app.test").texto).toBe("Aquí: https://app.test/r/pie\n\n📎 receta.pdf: https://app.test/r/pie/archivo");
  });
  it("sin código: el link original y /archivo/<token>, como antes", () => {
    const r = regla({ codigo: null, archivo_token: "tok" });
    expect(linksDeRegla(r, "https://app.test")).toEqual({ link: "https://ejemplo.com/guia", archivo: "https://app.test/archivo/tok" });
  });
  it("codigoDesde arma un código válido a partir de la palabra clave", () => {
    expect(codigoDesde("Guía Gratis 🔥")).toBe("guia-gratis");
    expect(codigoDesde("¡¡!!")).toMatch(/^[a-z0-9][a-z0-9-]*$/);
  });
  it("los robots de vista previa no cuentan como clic", () => {
    expect(esRobot("facebookexternalhit/1.1")).toBe(true);
    expect(esRobot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Instagram 300.0")).toBe(false);
    expect(esRobot(null)).toBe(true);
  });
  it("solo redirige a http(s)", () => {
    expect(destinoSeguro("https://ejemplo.com/x")).toBe("https://ejemplo.com/x");
    expect(destinoSeguro("javascript:alert(1)")).toBeNull();
    expect(destinoSeguro(null)).toBeNull();
  });
});

describe("botón antes del kit", () => {
  it("payload del botón ida y vuelta", () => {
    expect(leerPayloadKit(payloadKit(7, "1786"))).toEqual({ reglaId: 7, commentId: "1786" });
    expect(leerPayloadKit(payloadKit(7, null))).toEqual({ reglaId: 7, commentId: null });
    expect(leerPayloadKit("otra cosa")).toBeNull();
  });

  it("el cliente manda un button template con postback", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ message_id: "m1", recipient_id: "r1" })));
    const c = crearClienteInstagram({ apiBaseUrl: "https://graph.facebook.com", apiVersion: "v1.0", obtenerToken: async () => "tok", fetch });
    await c.enviarPrivateReply({ igUserId: "IG", commentId: "C1", texto: "Toca aquí", boton: { titulo: "Envíamelo", payload: "kit:1:C1" } });
    const cuerpo = JSON.parse(String((fetch.mock.calls[0] as unknown[] as [string, RequestInit])[1].body));
    expect(cuerpo.recipient).toEqual({ comment_id: "C1" });
    expect(cuerpo.message.attachment.payload).toMatchObject({
      template_type: "button",
      text: "Toca aquí",
      buttons: [{ type: "postback", title: "Envíamelo", payload: "kit:1:C1" }],
    });
  });

  it("comentario → mensaje con botón; al tocarlo se entrega el kit una sola vez", async () => {
    const p = contextoPrueba({ reglas: [regla({ con_boton: true, boton_texto: "Pásamelo", codigo: "guia" })] });
    await procesarEventos({ comentarios: extraerComentarios(payloadComentarios()), mensajes: [] }, p.ctx);
    const cli = p.clienteDe(1);
    expect(cli.enviarPrivateReply).toHaveBeenCalledTimes(1);
    const primera = cli.enviarPrivateReply.mock.calls[0][0];
    expect(primera.boton).toEqual({ titulo: "Pásamelo", payload: "kit:1:17860000000000001" });
    expect(primera.texto).not.toContain("ejemplo.com");

    const toque = {
      sender: { id: "990000000000001" },
      recipient: { id: p.repo.cuentas[0].ig_user_id },
      timestamp: p.ctx.ahora().getTime(),
      postback: { mid: "mid.boton1", title: "Pásamelo", payload: "kit:1:17860000000000001" },
    };
    await procesarEventos({ comentarios: [], mensajes: extraerMensajes(payloadMensajes([toque as never])) }, p.ctx);
    expect(cli.enviarMensaje).toHaveBeenCalledTimes(1);
    expect(cli.enviarMensaje.mock.calls[0][0].texto).toContain("https://app.test/r/guia");
    expect(p.n8n.pedirRespuesta).not.toHaveBeenCalled();

    // Tocar otra vez no vuelve a mandar el kit.
    await procesarEventos({ comentarios: [], mensajes: extraerMensajes(payloadMensajes([{ ...toque, postback: { ...toque.postback, mid: "mid.boton2" } } as never])) }, p.ctx);
    expect(cli.enviarMensaje).toHaveBeenCalledTimes(1);
  });

  it("si Instagram rechaza el botón (código 100), se manda el kit directo", async () => {
    const p = contextoPrueba({ reglas: [regla({ con_boton: true })] });
    const cli = p.clienteDe(1);
    cli.enviarPrivateReply.mockRejectedValueOnce(new ErrorApiInstagram("Invalid parameter", 400, 100));
    await procesarEventos({ comentarios: extraerComentarios(payloadComentarios()), mensajes: [] }, p.ctx);
    expect(cli.enviarPrivateReply).toHaveBeenCalledTimes(2);
    expect(cli.enviarPrivateReply.mock.calls[1][0].boton).toBeUndefined();
    expect(cli.enviarPrivateReply.mock.calls[1][0].texto).toContain("ejemplo.com");
    expect([...p.repo.comentarios.values()][0].resultado).toBe("enviado");
  });

  it.each([
    [false, "pide_seguir"],
    [null, "entregado"],
  ])("pedir seguir: si sigueCuenta es %s → %s", async (sigue, estado) => {
    const p = contextoPrueba({ reglas: [regla({ con_boton: true, pedir_seguir: true })] });
    p.clienteDe(1).obtenerPerfil.mockResolvedValue({ username: "ana", nombre: null, foto: null, sigueCuenta: sigue });
    const toque = {
      sender: { id: "IGSID-ANA" },
      recipient: { id: p.repo.cuentas[0].ig_user_id },
      timestamp: p.ctx.ahora().getTime(),
      postback: { mid: "mid.b", title: "Envíamelo", payload: "kit:1:dm" },
    };
    await procesarEventos({ comentarios: [], mensajes: extraerMensajes(payloadMensajes([toque as never])) }, p.ctx);
    const enviado = p.clienteDe(1).enviarMensaje.mock.calls[0][0];
    if (estado === "pide_seguir") {
      expect(enviado.texto).toMatch(/sigue la cuenta/);
      expect(enviado.boton?.payload).toBe("kit:1:dm");
    } else {
      expect(enviado.texto).toContain("ejemplo.com");
    }
  });
});

describe("nuevos disparadores", () => {
  const reglas = [
    regla({ id: 1, palabra_clave: "guia" }),
    regla({ id: 2, palabra_clave: "precio", disparadores: ["dm"] }),
    regla({ id: 3, palabra_clave: "promo", disparadores: ["historia_respuesta"] }),
    regla({ id: 4, palabra_clave: "mencion", disparadores: ["historia_mencion"] }),
  ];
  it("cada regla responde solo a sus disparadores", () => {
    expect(buscarRegla(reglas, "precio?", null)).toBeNull();
    expect(buscarRegla(reglas, "la guia", null)?.id).toBe(1);
    expect(buscarReglaMensaje(reglas, "dm", "¿PRECIOOO?")?.id).toBe(2);
    expect(buscarReglaMensaje(reglas, "dm", "la guia")).toBeNull();
    expect(buscarReglaMensaje(reglas, "historia_respuesta", "promo 🔥")?.id).toBe(3);
    expect(buscarReglaMensaje(reglas, "historia_mencion", null)?.id).toBe(4);
  });

  it("el webhook distingue respuesta a historia, mención y respuesta rápida", () => {
    const base = itemMensaje({ texto: "promo" });
    const historia = { ...base, message: { ...base.message, reply_to: { story: { id: "S1", url: "https://x" } } } };
    const mencion = { ...base, message: { mid: "mid.m", attachments: [{ type: "story_mention", payload: { url: "https://x" } }] } };
    const rapida = { ...base, message: { ...base.message, mid: "mid.q", quick_reply: { payload: "kit:4:dm" } } };
    const [h, m, q] = extraerMensajes(payloadMensajes([historia, mencion, rapida] as never));
    expect(h.historia).toBe("respuesta");
    expect(m.historia).toBe("mencion");
    expect(q.payload).toBe("kit:4:dm");
  });

  it("palabra clave por DM: responde la regla sin pasar por n8n y guarda el contacto", async () => {
    const p = contextoPrueba({ reglas });
    await procesarEventos({ comentarios: [], mensajes: extraerMensajes(payloadMensajes([itemMensaje({ texto: "precio porfa", timestamp: p.ctx.ahora().getTime() })])) }, p.ctx);
    expect(p.clienteDe(1).enviarMensaje).toHaveBeenCalledTimes(1);
    expect(p.n8n.pedirRespuesta).not.toHaveBeenCalled();
    expect(p.repo.mensajes.at(-1)).toMatchObject({ origen: "regla" });
    expect(p.repo.contactos[0]).toMatchObject({ ig_user_id: "IGSID-ANA", origen: "dm", regla_id: 2 });
  });

  it("un mensaje sin regla sigue yendo a n8n", async () => {
    const p = contextoPrueba({ reglas });
    await procesarEventos({ comentarios: [], mensajes: extraerMensajes(payloadMensajes([itemMensaje({ texto: "hola", timestamp: p.ctx.ahora().getTime() })])) }, p.ctx);
    expect(p.n8n.pedirRespuesta).toHaveBeenCalledTimes(1);
  });

  it("choques: reglas con disparadores distintos no chocan; dos por DM con la misma palabra sí", () => {
    const dm = { id: null, palabra_clave: "precio", disparadores: ["dm" as const], reel_id: null, activa: true };
    expect(revisarChoques({ ...dm, disparadores: ["comentario"] }, [{ ...dm, id: 2 }])).toEqual([]);
    expect(revisarChoques(dm, [{ ...dm, id: 2 }]).some((x) => x.nivel === "error")).toBe(true);
    // Por DM el reel no cuenta: chocan aunque tengan reels distintos.
    expect(revisarChoques({ ...dm, reel_id: "A" }, [{ ...dm, id: 2, reel_id: "B" }]).some((x) => x.nivel === "error")).toBe(true);
  });
});

describe("contactos y correos", () => {
  it.each([
    ["mi correo es Ana.Lopez+ig@Gmail.com gracias", "ana.lopez+ig@gmail.com"],
    ["ana@ejemplo.com.mx.", "ana@ejemplo.com.mx"],
    ["no tengo correo", null],
    ["@ana.lopez", null],
  ])("%j → %j", (texto, email) => {
    expect(extraerEmail(texto)).toBe(email);
  });

  it("guarda el contacto del comentario y luego el correo que manda por DM", async () => {
    const p = contextoPrueba();
    await procesarEventos({ comentarios: extraerComentarios(payloadComentarios([cambioComentario({ autorId: "IGSID-ANA" })])), mensajes: [] }, p.ctx);
    expect(p.repo.contactos[0]).toMatchObject({ ig_user_id: "IGSID-ANA", origen: "comentario", regla_id: 1, email: null });
    await procesarEventos(
      { comentarios: [], mensajes: extraerMensajes(payloadMensajes([itemMensaje({ texto: "ana@correo.com", timestamp: p.ctx.ahora().getTime() })])) },
      p.ctx,
    );
    expect(p.repo.contactos).toHaveLength(1);
    expect(p.repo.contactos[0]).toMatchObject({ origen: "comentario", email: "ana@correo.com" });
  });

  it("CSV: comillas, saltos de línea, BOM y fórmulas neutralizadas", () => {
    expect(celdaCsv('dijo "hola", ok')).toBe('"dijo ""hola"", ok"');
    expect(celdaCsv("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(celdaCsv(null)).toBe("");
    expect(armarCsv(["a", "b"], [["1", null]])).toBe("\uFEFFa,b\r\n1,\r\n");
  });
});

describe("estadísticas", () => {
  it("cuenta por regla, por reel y por día (incluye días sin datos)", () => {
    const est = calcularEstadisticas(
      {
        comentarios: [
          { media_id: "R1", regla_id: 1, resultado: "enviado", creado_en: "2026-12-10T10:00:00Z" },
          { media_id: "R1", regla_id: 1, resultado: "error", creado_en: "2026-12-12T10:00:00Z" },
          { media_id: "R2", regla_id: 2, resultado: "enviado", creado_en: "2026-12-12T11:00:00Z" },
        ],
        envios: [
          { regla_id: 1, media_id: "R1", estado: "enviado", respuesta_publica_estado: "enviada", creado_en: "2026-12-10T10:00:01Z" },
          { regla_id: 1, media_id: "R1", estado: "error", respuesta_publica_estado: "omitida", creado_en: "2026-12-12T10:00:01Z" },
          { regla_id: 2, media_id: "R2", estado: "enviado", respuesta_publica_estado: "omitida", creado_en: "2026-12-12T11:00:01Z" },
          { regla_id: 2, media_id: null, estado: "enviado", respuesta_publica_estado: "omitida", creado_en: "2026-12-12T12:00:01Z" },
        ],
        clics: [
          { regla_id: 1, creado_en: "2026-12-10T12:00:00Z" },
          { regla_id: 1, creado_en: "2026-12-11T12:00:00Z" },
        ],
      },
      { desde: new Date("2026-12-10T00:00:00Z"), hasta: new Date("2026-12-12T23:00:00Z"), zona: "UTC" },
    );
    expect(est.totales).toEqual({ detectados: 3, enviados: 3, errores: 1, respuestasPublicas: 1, clics: 2 });
    expect(est.porRegla.find((r) => r.reglaId === 1)).toMatchObject({ detectados: 2, enviados: 1, errores: 1, respuestasPublicas: 1, clics: 2 });
    expect(est.porReel.find((r) => r.mediaId === "R1")).toEqual({ mediaId: "R1", detectados: 2, enviados: 1, errores: 1, respuestasPublicas: 1 });
    expect(est.porReel.find((r) => r.mediaId === null)).toMatchObject({ enviados: 1 });
    expect(est.dias.map((d) => [d.dia, d.enviados])).toEqual([
      ["2026-12-10", 1],
      ["2026-12-11", 0],
      ["2026-12-12", 2],
    ]);
  });
  it("el día depende de la zona horaria", () => {
    expect(diaDe("2026-12-11T03:00:00Z", "UTC")).toBe("2026-12-11");
    expect(diaDe("2026-12-11T03:00:00Z", "America/Mexico_City")).toBe("2026-12-10");
  });
});

describe("modo prueba", () => {
  const reglas = [regla({ id: 1, palabra_clave: "guia", respuestas_publicas: ["¡Listo {username}!", "Revisa tu DM"], codigo: "guia" }), regla({ id: 2, palabra_clave: "guia", reel_id: "R9", mensaje: "Del reel" })];
  it("muestra la regla que gana, el DM y las variantes sin llamar a Meta", () => {
    const s = simular(reglas, { disparador: "comentario", texto: "GUIAAA 🔥", mediaId: null, username: "@ana" }, "https://app.test");
    expect(s.regla?.id).toBe(1);
    expect(s.kit).toBe("¡Hola ana! Aquí tienes la guía: https://app.test/r/guia");
    expect(s.respuestasPublicas).toEqual(["¡Listo ana!", "Revisa tu DM"]);
    expect(simular(reglas, { disparador: "comentario", texto: "guia", mediaId: "R9", username: "" }, null).regla?.id).toBe(2);
  });
  it("sin coincidencia lo dice", () => {
    const s = simular(reglas, { disparador: "dm", texto: "guia", mediaId: null, username: "" }, null);
    expect(s.regla).toBeNull();
    expect(s.notas.join(" ")).toMatch(/n8n/);
  });
});

describe("formulario: campos nuevos", () => {
  const base = { palabra_clave: "pie", mensaje: "hola", reel_id: "global", disparadores_en_form: "1" };
  it("lee disparadores, botón y código", () => {
    expect(
      leerRegla(form({ ...base, disparadores: ["comentario", "dm"], con_boton: "on", boton_texto: "Dámelo", pedir_seguir: "on", codigo: "Pie-2026" })),
    ).toMatchObject({ disparadores: ["comentario", "dm"], con_boton: true, boton_texto: "Dámelo", pedir_seguir: true, codigo: "pie-2026" });
  });
  it("sin casillas marcadas pide un disparador", () => {
    expect(leerRegla(form(base))).toMatch(/disparador/);
  });
  it("pedir seguir solo vale con botón; código con formato inválido se rechaza", () => {
    expect(leerRegla(form({ ...base, disparadores: "comentario", pedir_seguir: "on" }))).toMatchObject({ pedir_seguir: false });
    expect(leerRegla(form({ ...base, disparadores: "comentario", codigo: "mi código!" }))).toMatch(/código/i);
  });
  it("una regla solo de menciones no necesita palabra clave", () => {
    expect(leerRegla(form({ ...base, palabra_clave: "", disparadores: "historia_mencion" }))).toMatchObject({ palabra_clave: "mencion" });
  });
});
