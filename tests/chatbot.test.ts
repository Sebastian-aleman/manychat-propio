import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { procesarMensaje, type DependenciasChatbot } from "@/lib/chatbot/procesar-mensaje";
import { ErrorApiInstagram } from "@/lib/instagram/tipos";
import { extraerMensajes, type EventoMensaje } from "@/lib/instagram/webhook";
import { ErrorN8n } from "@/lib/n8n";
import { contextoPrueba } from "./fixtures/contexto";
import { MI_IG_ID, cuenta, itemMensaje, payloadMensajes } from "./fixtures/payloads";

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

/** Evento de mensaje parseado desde un payload real de webhook. */
function evento(o: Parameters<typeof itemMensaje>[0] = {}): EventoMensaje {
  return extraerMensajes(payloadMensajes([itemMensaje({ timestamp: p.ctx.ahora().getTime(), ...o })]))[0];
}

const recibir = (o: Parameters<typeof itemMensaje>[0] = {}) => procesarMensaje(evento(o), deps());
const conversacion = () => p.repo.conversaciones[0];

beforeEach(() => {
  p = contextoPrueba();
});
afterEach(() => vi.restoreAllMocks());

describe("chatbot: mensaje entrante", () => {
  it("manda el mensaje a n8n con el formato acordado y envía la respuesta con recipient.id", async () => {
    await recibir({ mid: "m-0", texto: "hola" }); // primer mensaje (queda en el historial)
    p.n8n.pedirRespuesta.mockClear();
    p.avanzar(60_000);

    const r = await recibir({ mid: "m-1", texto: "¿cuánto cuesta?" });

    expect(r).toMatchObject({ tipo: "respondido", texto: "¡Hola! ¿En qué te ayudo?" });
    expect(p.n8n.pedirRespuesta).toHaveBeenCalledWith("https://n8n.test/webhook/chat", {
      cuenta_id: 1,
      ig_user_id: MI_IG_ID,
      remitente_id: "IGSID-ANA",
      texto: "¿cuánto cuesta?",
      mid: "m-1",
      fecha: p.ctx.ahora().toISOString(),
      historial: [
        expect.objectContaining({ direccion: "entrante", origen: "usuario", texto: "hola" }),
        expect.objectContaining({ direccion: "saliente", origen: "bot", texto: "¡Hola! ¿En qué te ayudo?" }),
      ],
    });
    expect(p.clienteDe(1).enviarMensaje).toHaveBeenLastCalledWith({
      igUserId: MI_IG_ID,
      recipientId: "IGSID-ANA",
      texto: "¡Hola! ¿En qué te ayudo?",
    });
  });

  it("guarda entrantes y salientes en mensajes y actualiza la conversación", async () => {
    await recibir({ mid: "m-1", texto: "hola" });
    expect(p.repo.mensajes.map((m) => [m.direccion, m.origen, m.estado])).toEqual([
      ["entrante", "usuario", "respondido"],
      ["saliente", "bot", "enviado"],
    ]);
    expect(p.repo.mensajes[1].mid).toMatch(/^mid\.bot\./);
    expect(conversacion()).toMatchObject({
      ig_scoped_id: "IGSID-ANA",
      ultimo_mensaje_usuario: p.ctx.ahora().toISOString(),
      ultimo_mensaje_texto: "¡Hola! ¿En qué te ayudo?",
    });
  });

  it("el historial lleva como máximo los 10 mensajes anteriores", async () => {
    for (let i = 0; i < 8; i++) {
      await recibir({ mid: `m-${i}`, texto: `msg ${i}` });
      p.avanzar(1000);
    }
    const historial = p.n8n.pedirRespuesta.mock.calls.at(-1)![1].historial;
    expect(historial).toHaveLength(10);
    expect(historial.at(-1)).toMatchObject({ origen: "bot" });
    expect(historial.some((h) => h.texto === "msg 7")).toBe(false); // el actual va en `texto`
  });

  it("duplicado por mid: el mismo mensaje dos veces solo llama a n8n y responde una vez", async () => {
    expect((await recibir({ mid: "m-dup" })).tipo).toBe("respondido");
    expect(await recibir({ mid: "m-dup" })).toEqual({ tipo: "duplicado" });
    expect(p.n8n.pedirRespuesta).toHaveBeenCalledTimes(1);
    expect(p.clienteDe(1).enviarMensaje).toHaveBeenCalledTimes(1);
    expect(p.repo.mensajes.filter((m) => m.direccion === "entrante")).toHaveLength(1);
  });

  it("n8n con timeout: no manda nada, registra el error y alerta", async () => {
    p.n8n.pedirRespuesta.mockRejectedValueOnce(new ErrorN8n("n8n no respondió en 25 s (timeout)"));

    const r = await recibir({ mid: "m-1" });

    expect(r).toEqual({ tipo: "error_n8n", error: "n8n no respondió en 25 s (timeout)" });
    expect(p.clienteDe(1).enviarMensaje).not.toHaveBeenCalled();
    expect(p.repo.mensajes[0]).toMatchObject({ estado: "error", error: expect.stringContaining("timeout") });
    expect(p.alertas).toEqual([expect.objectContaining({ tipo: "n8n_fallo", cuenta: "Mi cuenta" })]);
  });

  it("si falla el envío a Instagram, se registra y alerta", async () => {
    p.clienteDe(1).enviarMensaje.mockRejectedValueOnce(new ErrorApiInstagram("User not found", 400, 100));
    const r = await recibir({ mid: "m-1" });
    expect(r.tipo).toBe("error_envio");
    expect(p.repo.mensajes[1]).toMatchObject({ origen: "bot", estado: "error" });
    expect(p.alertas).toEqual([expect.objectContaining({ tipo: "envio_fallido" })]);
  });

  it("respuesta vacía de n8n = no contestar", async () => {
    p.n8n.pedirRespuesta.mockResolvedValueOnce({ respuesta: "   " });
    expect(await recibir()).toEqual({ tipo: "sin_respuesta", motivo: "respuesta_vacia" });
    expect(p.clienteDe(1).enviarMensaje).not.toHaveBeenCalled();
  });

  it("pausar_bot de n8n: responde y pausa PAUSA_BOT_HORAS", async () => {
    p.n8n.pedirRespuesta.mockResolvedValueOnce({ respuesta: "Te paso con una persona", pausar_bot: true });
    expect(await recibir({ mid: "m-1" })).toMatchObject({ tipo: "respondido", pausado: true });
    expect(conversacion().bot_pausado_hasta).toBe(new Date(p.ctx.ahora().getTime() + 12 * H).toISOString());

    expect(await recibir({ mid: "m-2" })).toEqual({ tipo: "sin_respuesta", motivo: "bot_pausado" });
    expect(p.n8n.pedirRespuesta).toHaveBeenCalledTimes(1);
  });

  it("bot apagado en la conversación (panel): guarda el mensaje pero no llama a n8n", async () => {
    await recibir({ mid: "m-1" });
    conversacion().bot_activo = false;
    expect(await recibir({ mid: "m-2" })).toEqual({ tipo: "sin_respuesta", motivo: "bot_inactivo" });
    expect(p.n8n.pedirRespuesta).toHaveBeenCalledTimes(1);
    expect(p.repo.mensajes.find((m) => m.mid === "m-2")).toMatchObject({ estado: "sin_respuesta" });
  });

  it("cuenta sin n8n_webhook_url: no responde", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    p.repo.cuentas[0] = cuenta({ n8n_webhook_url: null });
    expect(await recibir()).toEqual({ tipo: "sin_respuesta", motivo: "sin_n8n" });
  });

  it("mensajes sin texto (foto, audio) se guardan pero no van a n8n", async () => {
    expect(await recibir({ texto: null })).toEqual({ tipo: "sin_respuesta", motivo: "sin_texto" });
    expect(p.n8n.pedirRespuesta).not.toHaveBeenCalled();
    expect(conversacion().ultimo_mensaje_texto).toBe("[adjunto]");
  });
});

describe("chatbot: ventana de 24 h", () => {
  it("no envía si el mensaje del usuario tiene más de 24 h (entrega tardía)", async () => {
    const r = await recibir({ timestamp: p.ctx.ahora().getTime() - 25 * H });
    expect(r).toEqual({ tipo: "fuera_de_ventana" });
    expect(p.clienteDe(1).enviarMensaje).not.toHaveBeenCalled();
    expect(p.repo.mensajes[0]).toMatchObject({ estado: "error", error: expect.stringContaining("24 h") });
  });

  it("se mide al momento de enviar: si n8n tardó y se cruzó el límite, no envía", async () => {
    p.n8n.pedirRespuesta.mockImplementationOnce(async () => {
      p.avanzar(5000); // n8n tarda 5 s
      return { respuesta: "tarde" };
    });
    const r = await recibir({ timestamp: p.ctx.ahora().getTime() - 24 * H + 2000 });
    expect(r).toEqual({ tipo: "fuera_de_ventana" });
    expect(p.clienteDe(1).enviarMensaje).not.toHaveBeenCalled();
  });

  it("dentro de las 24 h sí envía", async () => {
    expect((await recibir({ timestamp: p.ctx.ahora().getTime() - 23 * H })).tipo).toBe("respondido");
  });
});

describe("chatbot: ecos (mensajes que salen de mi cuenta)", () => {
  it("eco de una respuesta del bot (mismo mid): se ignora y NO pausa", async () => {
    await recibir({ mid: "m-1" });
    const midBot = p.repo.mensajes[1].mid!;
    expect(await recibir({ eco: true, mid: midBot, texto: "¡Hola! ¿En qué te ayudo?" })).toEqual({ tipo: "eco_propio" });
    expect(conversacion().bot_pausado_hasta).toBeNull();
    expect(p.repo.mensajes).toHaveLength(2);
  });

  it("eco que llega antes de que la app guarde el mid: se reconoce por el texto y NO pausa", async () => {
    let resultadoEco: unknown;
    p.clienteDe(1).enviarMensaje.mockImplementationOnce(async ({ texto }) => {
      // Meta entrega el eco mientras la app todavía espera la respuesta del envío.
      resultadoEco = await procesarMensaje(evento({ eco: true, mid: "mid.eco.rapido", texto }), deps());
      return { messageId: "mid.eco.rapido", recipientId: "IGSID-ANA" };
    });
    await recibir({ mid: "m-1" });
    expect(resultadoEco).toEqual({ tipo: "eco_propio" });
    expect(conversacion().bot_pausado_hasta).toBeNull();
  });

  it("eco de una private reply de comentario (mid en envios_dm): se ignora", async () => {
    await p.repo.registrarEnvio({
      cuenta_id: 1, comment_id: "c-1", media_id: null, regla_id: 1, ig_user_id: "IGSID-ANA", username: "ana",
      mensaje: "Aquí tienes la guía", estado: "enviado", error: null, message_id: "mid.private",
      respuesta_publica: null, respuesta_publica_estado: "omitida", respuesta_publica_error: null,
    });
    expect(await recibir({ eco: true, mid: "mid.private", texto: "Aquí tienes la guía" })).toEqual({ tipo: "eco_propio" });
    expect(p.repo.conversaciones).toHaveLength(0);
  });

  it("eco que NO mandó la app = respondí a mano: se guarda y pausa el bot PAUSA_BOT_HORAS", async () => {
    await recibir({ mid: "m-1" });
    p.avanzar(60_000);

    const r = await recibir({ eco: true, mid: "mid.manual", texto: "Hola Ana, te escribo yo" });

    const hasta = new Date(p.ctx.ahora().getTime() + 12 * H).toISOString();
    expect(r).toEqual({ tipo: "respuesta_manual", pausadoHasta: hasta });
    expect(conversacion().bot_pausado_hasta).toBe(hasta);
    expect(p.repo.mensajes.at(-1)).toMatchObject({ direccion: "saliente", origen: "manual", mid: "mid.manual" });

    // Mientras dure la pausa el bot no contesta…
    p.n8n.pedirRespuesta.mockClear();
    expect(await recibir({ mid: "m-2" })).toEqual({ tipo: "sin_respuesta", motivo: "bot_pausado" });
    expect(p.n8n.pedirRespuesta).not.toHaveBeenCalled();

    // …y al terminar vuelve a contestar.
    p.avanzar(12 * H + 1000);
    expect((await recibir({ mid: "m-3" })).tipo).toBe("respondido");
  });

  it("respuesta manual mientras n8n pensaba: la respuesta del bot se descarta", async () => {
    p.n8n.pedirRespuesta.mockImplementationOnce(async () => {
      await procesarMensaje(evento({ eco: true, mid: "mid.manual", texto: "contesto yo" }), deps());
      return { respuesta: "respuesta del bot" };
    });
    expect(await recibir({ mid: "m-1" })).toEqual({ tipo: "sin_respuesta", motivo: "bot_pausado" });
    expect(p.clienteDe(1).enviarMensaje).not.toHaveBeenCalled();
  });

  it("el mismo eco manual entregado dos veces se procesa una sola vez", async () => {
    await recibir({ eco: true, mid: "mid.manual", texto: "hola" });
    expect(await recibir({ eco: true, mid: "mid.manual", texto: "hola" })).toEqual({ tipo: "duplicado" });
    expect(p.repo.mensajes).toHaveLength(1);
  });

  it("PAUSA_BOT_HORAS configura la duración (default 12)", async () => {
    const { pausaBotHoras } = await import("@/lib/config");
    vi.stubEnv("PAUSA_BOT_HORAS", "");
    expect(pausaBotHoras()).toBe(12);
    vi.stubEnv("PAUSA_BOT_HORAS", "4");
    expect(pausaBotHoras()).toBe(4);
    vi.stubEnv("PAUSA_BOT_HORAS", "abc");
    expect(pausaBotHoras()).toBe(12);
    vi.unstubAllEnvs();
  });
});

describe("parseo del campo messages", () => {
  it("ignora lecturas, reacciones y mensajes borrados", () => {
    const payload = {
      object: "instagram",
      entry: [
        {
          id: MI_IG_ID,
          time: 1,
          messaging: [
            { sender: { id: "a" }, recipient: { id: MI_IG_ID }, timestamp: 1, read: { mid: "x" } },
            { sender: { id: "a" }, recipient: { id: MI_IG_ID }, timestamp: 1, reaction: { mid: "x", reaction: "love" } },
            { sender: { id: "a" }, recipient: { id: MI_IG_ID }, timestamp: 1, message: { mid: "y", is_deleted: true } },
            { sender: { id: "a" }, recipient: { id: MI_IG_ID }, timestamp: 1765440000123, message: { mid: "z", text: "hola" } },
          ],
        },
      ],
    };
    const eventos = extraerMensajes(payload);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({ mid: "z", texto: "hola", esEco: false, remitenteId: "a", cuentaId: MI_IG_ID });
    expect(eventos[0].fecha?.toISOString()).toBe("2025-12-11T08:00:00.123Z");
  });
});
