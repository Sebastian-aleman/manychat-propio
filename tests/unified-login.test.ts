/**
 * Payloads con la forma de Instagram API with Unified Login: objeto "instagram",
 * entry[].id = ig_user_id de la cuenta, changes[] para "comments" y messaging[] para "messages".
 * Cuenta del bot: sebas.pregunta (17841442791281353); la otra cuenta evaluadora solo comenta.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RepositorioMemoria } from "@/lib/db/memoria";
import { firmar } from "@/lib/firma";
import { extraerComentarios, extraerMensajes } from "@/lib/instagram/webhook";
import { clienteMock } from "./fixtures/cliente-mock";
import { APP_SECRET, CLAVE_PRUEBA, VERIFY_TOKEN, cuenta, regla } from "./fixtures/payloads";

const tareas: Array<Promise<void>> = [];
vi.mock("@/lib/segundo-plano", () => ({
  enSegundoPlano: (tarea: () => Promise<void>) => {
    tareas.push(tarea());
  },
}));

let repo: RepositorioMemoria;
let cliente: ReturnType<typeof clienteMock>;
let n8n: { pedirRespuesta: ReturnType<typeof vi.fn> };
vi.mock("@/lib/dependencias", () => ({
  obtenerContexto: () => ({ repo, crearCliente: () => cliente, clave: CLAVE_PRUEBA, alertar: async () => {}, ahora: () => new Date(), n8n, pausaBotHoras: 12, esperaEcoMs: 0 }),
}));

const { POST } = await import("@/app/api/webhook/instagram/route");

const BOT = "17841442791281353"; // sebas.pregunta
const EVALUADOR = "1122334455667788"; // IGSID de la cuenta evaluadora que comenta y escribe
const REEL = "18011111111111111";

async function enviar(payload: unknown) {
  const cuerpo = JSON.stringify(payload);
  const res = await POST(
    new Request("https://app.test/api/webhook/instagram", {
      method: "POST",
      headers: { "content-type": "application/json", "x-hub-signature-256": firmar(cuerpo, APP_SECRET) },
      body: cuerpo,
    }),
  );
  await Promise.all(tareas.splice(0));
  return res;
}

const ahoraS = () => Math.floor(Date.now() / 1000);

function comentario(id = "17900000000000001", texto = "guia") {
  return {
    field: "comments",
    value: { from: { id: EVALUADOR, username: "evaluador.pruebas" }, media: { id: REEL, media_product_type: "REELS" }, id, text: texto },
  };
}

function dm(mid: string, texto: string, o: { eco?: boolean } = {}) {
  const [sender, recipient] = o.eco ? [BOT, EVALUADOR] : [EVALUADOR, BOT];
  return {
    sender: { id: sender },
    recipient: { id: recipient },
    timestamp: Date.now(),
    message: { mid, text: texto, ...(o.eco ? { is_echo: true } : {}) },
  };
}

beforeEach(() => {
  vi.stubEnv("IG_APP_SECRET", APP_SECRET);
  vi.stubEnv("IG_VERIFY_TOKEN", VERIFY_TOKEN);
  repo = new RepositorioMemoria({ cuentas: [cuenta({ ig_user_id: BOT, nombre: "sebas.pregunta" })], reglas: [regla()] });
  cliente = clienteMock();
  n8n = { pedirRespuesta: vi.fn(async () => ({ respuesta: "¡Hola! Soy el bot." })) };
  tareas.length = 0;
});

describe("forma del payload (Unified Login)", () => {
  it("extrae comments de changes[] y messages de messaging[] en el mismo payload, con entry.id como cuenta", () => {
    const payload = {
      object: "instagram",
      entry: [{ id: BOT, time: ahoraS(), changes: [comentario()], messaging: [dm("m-1", "hola")] }],
    };
    expect(extraerComentarios(payload)).toEqual([
      expect.objectContaining({ cuentaId: BOT, commentId: "17900000000000001", autorId: EVALUADOR, mediaId: REEL, texto: "guia" }),
    ]);
    expect(extraerMensajes(payload)).toEqual([
      expect.objectContaining({ cuentaId: BOT, remitenteId: EVALUADOR, destinatarioId: BOT, mid: "m-1", texto: "hola", esEco: false }),
    ]);
  });

  it("acepta también messages con la forma de changes[] (p. ej. botón de prueba de Meta)", () => {
    const payload = { object: "instagram", entry: [{ id: BOT, time: ahoraS(), changes: [{ field: "messages", value: dm("m-2", "hola") }] }] };
    expect(extraerMensajes(payload)).toEqual([expect.objectContaining({ cuentaId: BOT, mid: "m-2", texto: "hola" })]);
    expect(extraerComentarios(payload)).toEqual([]);
  });

  it("ignora objetos que no son instagram (p. ej. page)", () => {
    const payload = { object: "page", entry: [{ id: BOT, changes: [comentario()], messaging: [dm("m-3", "hola")] }] };
    expect(extraerComentarios(payload)).toEqual([]);
    expect(extraerMensajes(payload)).toEqual([]);
  });
});

describe("webhook de punta a punta con la cuenta del bot", () => {
  it("comentario del evaluador en un reel → private reply desde la cuenta del bot", async () => {
    const res = await enviar({ object: "instagram", entry: [{ id: BOT, time: ahoraS(), changes: [comentario()] }] });
    expect(res.status).toBe(200);
    expect(cliente.enviarPrivateReply).toHaveBeenCalledWith(expect.objectContaining({ igUserId: BOT, commentId: "17900000000000001" }));
  });

  it("DM del evaluador → n8n → respuesta por DM al IGSID del evaluador", async () => {
    const res = await enviar({ object: "instagram", entry: [{ id: BOT, time: ahoraS(), messaging: [dm("m-4", "hola bot")] }] });
    expect(res.status).toBe(200);
    expect(n8n.pedirRespuesta).toHaveBeenCalledWith(
      "https://n8n.test/webhook/chat",
      expect.objectContaining({ ig_user_id: BOT, remitente_id: EVALUADOR, texto: "hola bot" }),
    );
    expect(cliente.enviarMensaje).toHaveBeenCalledWith({ igUserId: BOT, recipientId: EVALUADOR, texto: "¡Hola! Soy el bot." });
  });

  it("un entry.id que no es una cuenta registrada se ignora", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await enviar({ object: "instagram", entry: [{ id: "999", time: ahoraS(), messaging: [dm("m-5", "hola")] }] });
    expect(n8n.pedirRespuesta).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("cuenta desconocida 999"));
    warn.mockRestore();
  });
});
