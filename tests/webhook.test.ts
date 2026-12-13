import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RepositorioMemoria } from "@/lib/db/memoria";
import { ErrorApiInstagram } from "@/lib/instagram/tipos";
import { firmar } from "@/lib/firma";
import { clienteMock } from "./fixtures/cliente-mock";
import {
  APP_SECRET,
  MI_IG_ID,
  VERIFY_TOKEN,
  CLAVE_PRUEBA,
  cambioComentario,
  cuenta,
  itemMensaje,
  payloadComentarios,
  payloadMensajes,
  regla,
} from "./fixtures/payloads";

// --- Mocks: tareas en segundo plano y dependencias reales ---------------------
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
  obtenerContexto: () => ({ repo, crearCliente: () => cliente, clave: CLAVE_PRUEBA, alertar: async () => {}, ahora: () => new Date(), n8n, pausaBotHoras: 12, esperaEcoMs: 0, urlBase: "https://app.test" }),
}));

const { GET, POST } = await import("@/app/api/webhook/instagram/route");

// --- Helpers ------------------------------------------------------------------
const URL_WEBHOOK = "https://app.test/api/webhook/instagram";

function peticionFirmada(payload: unknown, firma?: string | null) {
  const cuerpo = JSON.stringify(payload);
  const headers: Record<string, string> = { "content-type": "application/json" };
  const f = firma === undefined ? firmar(cuerpo, APP_SECRET) : firma;
  if (f !== null) headers["x-hub-signature-256"] = f;
  return new Request(URL_WEBHOOK, { method: "POST", headers, body: cuerpo });
}

async function enviar(payload: unknown, firma?: string | null) {
  const res = await POST(peticionFirmada(payload, firma));
  await Promise.all(tareas.splice(0));
  return res;
}

beforeEach(() => {
  vi.stubEnv("IG_APP_SECRET", APP_SECRET);
  vi.stubEnv("IG_VERIFY_TOKEN", VERIFY_TOKEN);
  repo = new RepositorioMemoria({ cuentas: [cuenta()], reglas: [regla()] });
  cliente = clienteMock();
  n8n = { pedirRespuesta: vi.fn(async () => ({ respuesta: "¡Hola! Soy el bot." })) };
  tareas.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// --- GET: verificación --------------------------------------------------------
describe("GET /api/webhook/instagram (verificación)", () => {
  it("devuelve hub.challenge si el verify_token coincide", async () => {
    const url = `${URL_WEBHOOK}?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=1158201444`;
    const res = await GET(new Request(url));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("1158201444");
  });

  it("responde 403 si el verify_token no coincide", async () => {
    const url = `${URL_WEBHOOK}?hub.mode=subscribe&hub.verify_token=otro&hub.challenge=1158201444`;
    const res = await GET(new Request(url));
    expect(res.status).toBe(403);
  });

  it("responde 403 si no hay IG_VERIFY_TOKEN configurado", async () => {
    vi.stubEnv("IG_VERIFY_TOKEN", "");
    const url = `${URL_WEBHOOK}?hub.mode=subscribe&hub.verify_token=&hub.challenge=1`;
    expect((await GET(new Request(url))).status).toBe(403);
  });
});

// --- POST: firma --------------------------------------------------------------
describe("POST /api/webhook/instagram (firma)", () => {
  it("firma válida → 200 y procesa", async () => {
    const res = await enviar(payloadComentarios());
    expect(res.status).toBe(200);
    expect(cliente.enviarPrivateReply).toHaveBeenCalledTimes(1);
  });

  it("firma inválida → 401 y no procesa nada", async () => {
    const res = await enviar(payloadComentarios(), "sha256=" + "0".repeat(64));
    expect(res.status).toBe(401);
    expect(cliente.enviarPrivateReply).not.toHaveBeenCalled();
    expect(repo.comentarios.size).toBe(0);
  });

  it("firma con otro secreto → 401", async () => {
    const payload = payloadComentarios();
    const res = await enviar(payload, firmar(JSON.stringify(payload), "otro-secreto"));
    expect(res.status).toBe(401);
  });

  it("sin cabecera de firma → 401", async () => {
    const res = await enviar(payloadComentarios(), null);
    expect(res.status).toBe(401);
  });

  it("cuerpo alterado después de firmar → 401", async () => {
    const original = JSON.stringify(payloadComentarios());
    const firma = firmar(original, APP_SECRET);
    const alterado = original.replace("GUÍA", "GUIA");
    const res = await POST(
      new Request(URL_WEBHOOK, { method: "POST", headers: { "x-hub-signature-256": firma }, body: alterado }),
    );
    expect(res.status).toBe(401);
  });

  it("sin IG_APP_SECRET configurado → 401", async () => {
    vi.stubEnv("IG_APP_SECRET", "");
    const res = await enviar(payloadComentarios());
    expect(res.status).toBe(401);
  });
});

// --- POST: motor de reglas ----------------------------------------------------
describe("POST /api/webhook/instagram (motor de reglas)", () => {
  it("regla que aplica: manda la private reply con la plantilla llena y lo registra", async () => {
    const res = await enviar(payloadComentarios([cambioComentario({ commentId: "c-1", texto: "quiero la GuÍa!!" })]));

    expect(res.status).toBe(200);
    expect(cliente.enviarPrivateReply).toHaveBeenCalledWith({
      igUserId: MI_IG_ID,
      commentId: "c-1",
      texto: "¡Hola ana.lopez! Aquí tienes la guía: https://ejemplo.com/guia",
    });
    expect(cliente.responderComentario).not.toHaveBeenCalled();
    expect(repo.envios).toHaveLength(1);
    expect(repo.envios[0]).toMatchObject({
      comment_id: "c-1",
      regla_id: 1,
      estado: "enviado",
      error: null,
      message_id: "mid.prueba",
      respuesta_publica_estado: "omitida",
    });
    expect(repo.comentarios.get("c-1")?.resultado).toBe("enviado");
  });

  it("regla con respuesta pública: también responde el comentario", async () => {
    repo.reglas = [regla({ respuesta_publica: "¡Revisa tus DMs, {username}!" })];
    await enviar(payloadComentarios([cambioComentario({ commentId: "c-2" })]));

    expect(cliente.responderComentario).toHaveBeenCalledWith({
      commentId: "c-2",
      texto: "¡Revisa tus DMs, ana.lopez!",
    });
    expect(repo.envios[0].respuesta_publica_estado).toBe("enviada");
  });

  it("comentario sin palabra clave: no manda nada y queda como sin_coincidencia", async () => {
    const res = await enviar(payloadComentarios([cambioComentario({ commentId: "c-3", texto: "qué buen video" })]));

    expect(res.status).toBe(200);
    expect(cliente.enviarPrivateReply).not.toHaveBeenCalled();
    expect(repo.envios).toHaveLength(0);
    expect(repo.comentarios.get("c-3")?.resultado).toBe("sin_coincidencia");
  });

  it("palabra clave dentro de otra palabra no cuenta (guia ≠ guiarte)", async () => {
    await enviar(payloadComentarios([cambioComentario({ texto: "puedo guiarte" })]));
    expect(cliente.enviarPrivateReply).not.toHaveBeenCalled();
  });

  it("regla de otro reel no aplica", async () => {
    repo.reglas = [regla({ reel_id: "otro-reel" })];
    await enviar(payloadComentarios());
    expect(cliente.enviarPrivateReply).not.toHaveBeenCalled();
  });

  it("regla inactiva no aplica", async () => {
    repo.reglas = [regla({ activa: false })];
    await enviar(payloadComentarios());
    expect(cliente.enviarPrivateReply).not.toHaveBeenCalled();
  });

  it("duplicado: el mismo comment_id dos veces solo manda 1 DM", async () => {
    const payload = payloadComentarios([cambioComentario({ commentId: "c-dup" })]);
    const r1 = await enviar(payload);
    const r2 = await enviar(payload);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(cliente.enviarPrivateReply).toHaveBeenCalledTimes(1);
    expect(repo.envios).toHaveLength(1);
  });

  it("duplicado dentro del mismo payload: solo 1 DM", async () => {
    const c = cambioComentario({ commentId: "c-dup2" });
    await enviar(payloadComentarios([c, c]));
    expect(cliente.enviarPrivateReply).toHaveBeenCalledTimes(1);
  });

  it("comentario de mi propia cuenta: se ignora (no DM, no registro)", async () => {
    const res = await enviar(
      payloadComentarios([cambioComentario({ commentId: "c-propio", autorId: MI_IG_ID, texto: "guia" })]),
    );

    expect(res.status).toBe(200);
    expect(cliente.enviarPrivateReply).not.toHaveBeenCalled();
    expect(repo.comentarios.has("c-propio")).toBe(false);
  });

  it("comentario de más de 7 días: no manda DM y queda como expirado", async () => {
    const hace8Dias = Math.floor(Date.now() / 1000) - 8 * 24 * 3600;
    await enviar(payloadComentarios([cambioComentario({ commentId: "c-viejo" })], hace8Dias));

    expect(cliente.enviarPrivateReply).not.toHaveBeenCalled();
    expect(repo.comentarios.get("c-viejo")?.resultado).toBe("expirado");
  });

  it("error de la API: el webhook responde 200, se registra el error y no se responde en público", async () => {
    repo.reglas = [regla({ respuesta_publica: "Te escribí por DM" })];
    cliente.enviarPrivateReply.mockRejectedValueOnce(
      new ErrorApiInstagram("This message is sent outside of allowed window.", 400, 10, 2534022, "trace123"),
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await enviar(payloadComentarios([cambioComentario({ commentId: "c-err" })]));

    expect(res.status).toBe(200);
    expect(repo.envios).toHaveLength(1);
    expect(repo.envios[0]).toMatchObject({ estado: "error", message_id: null, respuesta_publica_estado: "omitida" });
    expect(repo.envios[0].error).toContain("outside of allowed window");
    expect(repo.envios[0].error).toContain("code 10");
    expect(repo.comentarios.get("c-err")?.resultado).toBe("error");
    expect(cliente.responderComentario).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled(); // error de API controlado, no un crash
  });

  it("error de la API en un comentario no impide procesar los demás del mismo payload", async () => {
    cliente.enviarPrivateReply.mockRejectedValueOnce(new ErrorApiInstagram("boom", 500));
    await enviar(
      payloadComentarios([cambioComentario({ commentId: "c-a" }), cambioComentario({ commentId: "c-b" })]),
    );

    expect(cliente.enviarPrivateReply).toHaveBeenCalledTimes(2);
    expect(repo.envios.map((e) => [e.comment_id, e.estado])).toEqual([
      ["c-a", "error"],
      ["c-b", "enviado"],
    ]);
  });

  it("error en la respuesta pública: el DM queda enviado y se registra el error de la pública", async () => {
    repo.reglas = [regla({ respuesta_publica: "Te escribí por DM" })];
    cliente.responderComentario.mockRejectedValueOnce(new ErrorApiInstagram("Permissions error", 403, 200));
    await enviar(payloadComentarios([cambioComentario({ commentId: "c-pub" })]));

    expect(repo.envios[0]).toMatchObject({ estado: "enviado", respuesta_publica_estado: "error" });
    expect(repo.envios[0].respuesta_publica_error).toContain("Permissions error");
  });

  it("fallo inesperado (p. ej. base de datos caída) tampoco tumba el webhook", async () => {
    vi.spyOn(repo, "reclamarComentario").mockRejectedValue(new Error("connection refused"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await enviar(payloadComentarios());
    expect(res.status).toBe(200);
    expect(cliente.enviarPrivateReply).not.toHaveBeenCalled();
  });

  it("eventos que no son de comentarios se aceptan con 200 y se ignoran", async () => {
    const res = await enviar({
      object: "instagram",
      entry: [{ id: MI_IG_ID, time: 1, changes: [{ field: "mentions", value: { media_id: "1" } }] }],
    });
    expect(res.status).toBe(200);
    expect(tareas).toHaveLength(0);
    expect(cliente.enviarPrivateReply).not.toHaveBeenCalled();
  });

  it("JSON inválido con firma válida → 400", async () => {
    const cuerpo = "{no es json";
    const res = await POST(
      new Request(URL_WEBHOOK, {
        method: "POST",
        headers: { "x-hub-signature-256": firmar(cuerpo, APP_SECRET) },
        body: cuerpo,
      }),
    );
    expect(res.status).toBe(400);
  });
});

// --- POST: chatbot (campo "messages") -----------------------------------------
describe("POST /api/webhook/instagram (messages)", () => {
  it("responde 200 y en segundo plano manda el DM a n8n y envía la respuesta", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const res = await enviar(payloadMensajes([itemMensaje({ mid: "m-1", texto: "hola" })]));

    expect(res.status).toBe(200);
    expect(n8n.pedirRespuesta).toHaveBeenCalledWith(
      "https://n8n.test/webhook/chat",
      expect.objectContaining({ texto: "hola", mid: "m-1", remitente_id: "IGSID-ANA" }),
    );
    expect(cliente.enviarMensaje).toHaveBeenCalledWith({ igUserId: MI_IG_ID, recipientId: "IGSID-ANA", texto: "¡Hola! Soy el bot." });
  });

  it("la respuesta 200 no espera a n8n (procesamiento en segundo plano)", async () => {
    let soltar!: () => void;
    n8n.pedirRespuesta.mockImplementation(() => new Promise((r) => (soltar = () => r({ respuesta: "ok" }))));
    vi.spyOn(console, "log").mockImplementation(() => {});

    const res = await POST(peticionFirmada(payloadMensajes([itemMensaje({ mid: "m-lento" })])));
    expect(res.status).toBe(200);
    expect(cliente.enviarMensaje).not.toHaveBeenCalled();

    await vi.waitFor(() => expect(n8n.pedirRespuesta).toHaveBeenCalled());
    soltar();
    await Promise.all(tareas.splice(0));
    expect(cliente.enviarMensaje).toHaveBeenCalledTimes(1);
  });

  it("mensajes con firma inválida no se procesan", async () => {
    const res = await enviar(payloadMensajes(), "sha256=" + "0".repeat(64));
    expect(res.status).toBe(401);
    expect(n8n.pedirRespuesta).not.toHaveBeenCalled();
  });

  it("si n8n falla, el webhook igual responde 200", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    n8n.pedirRespuesta.mockRejectedValueOnce(new Error("n8n caído"));
    const res = await enviar(payloadMensajes());
    expect(res.status).toBe(200);
    expect(cliente.enviarMensaje).not.toHaveBeenCalled();
    expect(repo.mensajes[0]).toMatchObject({ estado: "error" });
  });
});
