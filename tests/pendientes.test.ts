import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorApiInstagram } from "@/lib/instagram/tipos";
import { procesarComentario } from "@/lib/motor/procesar-comentario";
import { MAX_INTENTOS, revisarPendientes } from "@/lib/tareas/revisar-pendientes";
import { contextoPrueba } from "./fixtures/contexto";
import { cuenta } from "./fixtures/payloads";

const MIN = 60 * 1000;
const DIA = 24 * 60 * MIN;

/** Deja un comentario en "pendiente" como si la función hubiera muerto después de reclamarlo. */
async function dejarPendiente(p: ReturnType<typeof contextoPrueba>, commentId: string, opciones: { texto?: string; fecha?: Date } = {}) {
  await p.repo.reclamarComentario({
    cuenta_id: 1,
    comment_id: commentId,
    media_id: "reel-1",
    ig_user_id: "IGSID-ANA",
    username: "ana",
    texto: opciones.texto ?? "quiero la guia",
    fecha_comentario: (opciones.fecha ?? p.ctx.ahora()).toISOString(),
  });
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("cron de pendientes", () => {
  it("reprocesa un pendiente de más de 10 min y manda el DM una sola vez", async () => {
    const p = contextoPrueba();
    await dejarPendiente(p, "c-1");
    p.avanzar(11 * MIN);

    const r = await revisarPendientes(p.ctx);

    expect(r).toEqual([expect.objectContaining({ comment_id: "c-1", accion: "reprocesado", resultado: "enviado" })]);
    expect(p.clienteDe(1).enviarPrivateReply).toHaveBeenCalledTimes(1);
    expect(p.repo.comentarios.get("c-1")?.resultado).toBe("enviado");
    expect(p.alertas).toEqual([expect.objectContaining({ tipo: "comentarios_pendientes", mensaje: expect.stringContaining("reprocesado: 1") })]);

    // Segunda corrida: ya no está pendiente → nada.
    p.avanzar(15 * MIN);
    expect(await revisarPendientes(p.ctx)).toEqual([]);
    expect(p.clienteDe(1).enviarPrivateReply).toHaveBeenCalledTimes(1);
  });

  it("no toca pendientes de menos de 10 min (pueden seguir en proceso)", async () => {
    const p = contextoPrueba();
    await dejarPendiente(p, "c-1");
    p.avanzar(5 * MIN);
    expect(await revisarPendientes(p.ctx)).toEqual([]);
    expect(p.clienteDe(1).enviarPrivateReply).not.toHaveBeenCalled();
  });

  it("si ya hay un envío exitoso para ese comment_id NO reenvía (lo marca enviado)", async () => {
    const p = contextoPrueba();
    await dejarPendiente(p, "c-1");
    // La función murió después de registrar el envío pero antes de marcar el comentario.
    await p.repo.registrarEnvio({
      cuenta_id: 1, comment_id: "c-1", media_id: "reel-1", regla_id: 1, ig_user_id: "IGSID-ANA", username: "ana",
      mensaje: "hola", estado: "enviado", error: null, message_id: "mid.1",
      respuesta_publica: null, respuesta_publica_estado: "omitida", respuesta_publica_error: null,
    });
    p.avanzar(11 * MIN);

    const r = await revisarPendientes(p.ctx);

    expect(r[0].accion).toBe("ya_enviado");
    expect(p.clienteDe(1).enviarPrivateReply).not.toHaveBeenCalled();
    expect(p.repo.comentarios.get("c-1")?.resultado).toBe("enviado");
  });

  it("un envío previo con ERROR sí permite reprocesar", async () => {
    const p = contextoPrueba();
    await dejarPendiente(p, "c-1");
    await p.repo.registrarEnvio({
      cuenta_id: 1, comment_id: "c-1", media_id: null, regla_id: 1, ig_user_id: null, username: null,
      mensaje: "hola", estado: "error", error: "timeout", message_id: null,
      respuesta_publica: null, respuesta_publica_estado: "omitida", respuesta_publica_error: null,
    });
    p.avanzar(11 * MIN);
    await revisarPendientes(p.ctx);
    expect(p.clienteDe(1).enviarPrivateReply).toHaveBeenCalledTimes(1);
  });

  it("fuera de los 7 días: no reenvía, lo marca error y alerta", async () => {
    const p = contextoPrueba();
    await dejarPendiente(p, "c-viejo", { fecha: new Date(p.ctx.ahora().getTime() - 6.99 * DIA) });
    p.avanzar(1 * DIA);

    const r = await revisarPendientes(p.ctx);

    expect(r[0].accion).toBe("expirado");
    expect(p.clienteDe(1).enviarPrivateReply).not.toHaveBeenCalled();
    expect(p.repo.comentarios.get("c-viejo")?.resultado).toBe("error");
    expect(p.alertas[0]).toMatchObject({ tipo: "comentarios_pendientes", mensaje: expect.stringContaining("c-viejo") });
  });

  it("dos corridas simultáneas del cron no mandan dos DMs", async () => {
    const p = contextoPrueba();
    await dejarPendiente(p, "c-1");
    p.avanzar(11 * MIN);
    // El envío tarda: mientras tanto arranca la segunda corrida.
    p.clienteDe(1).enviarPrivateReply.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return { messageId: "mid.1", recipientId: "x" };
    });

    const [a, b] = await Promise.all([revisarPendientes(p.ctx), revisarPendientes(p.ctx)]);

    expect(p.clienteDe(1).enviarPrivateReply).toHaveBeenCalledTimes(1);
    expect([...a, ...b].map((r) => r.accion).sort()).toEqual(["reprocesado", "tomado"]);
  });

  it("el webhook duplicado de un pendiente tampoco reenvía (comment_id ya reclamado)", async () => {
    const p = contextoPrueba();
    await dejarPendiente(p, "c-1");
    const r = await procesarComentario(
      { commentId: "c-1", texto: "guia", mediaId: null, mediaProductType: null, autorId: "x", username: "x", parentId: null, cuentaId: "1", fecha: null },
      { repo: p.repo, cliente: p.clienteDe(1), cuenta: p.repo.cuentas[0] },
    );
    expect(r.tipo).toBe("duplicado");
    expect(p.clienteDe(1).enviarPrivateReply).not.toHaveBeenCalled();
  });

  it(`tras ${MAX_INTENTOS} reprocesos fallidos lo marca error`, async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const p = contextoPrueba();
    await dejarPendiente(p, "c-1");
    // Falla la base al registrar → queda pendiente cada vez.
    vi.spyOn(p.repo, "registrarEnvio").mockRejectedValue(new Error("db caída"));
    for (let i = 0; i < MAX_INTENTOS; i++) {
      p.avanzar(11 * MIN);
      expect((await revisarPendientes(p.ctx))[0].accion).toBe("fallo");
    }
    p.avanzar(11 * MIN);
    expect((await revisarPendientes(p.ctx))[0].accion).toBe("sin_intentos");
    expect(p.repo.comentarios.get("c-1")?.resultado).toBe("error");
  });

  it("si el reproceso falla en la API, queda registrado y alerta envio_fallido", async () => {
    const p = contextoPrueba();
    await dejarPendiente(p, "c-1");
    p.clienteDe(1).enviarPrivateReply.mockRejectedValueOnce(new ErrorApiInstagram("boom", 500));
    p.avanzar(11 * MIN);
    await revisarPendientes(p.ctx);
    expect(p.repo.comentarios.get("c-1")?.resultado).toBe("error");
    expect(p.alertas.map((a) => a.tipo)).toEqual(["envio_fallido", "comentarios_pendientes"]);
  });

  it("cuenta desactivada: se marca error sin enviar", async () => {
    const p = contextoPrueba({ cuentas: [cuenta({ activa: false })] });
    await dejarPendiente(p, "c-1");
    p.avanzar(11 * MIN);
    expect((await revisarPendientes(p.ctx))[0].accion).toBe("cuenta_inactiva");
    expect(p.clienteDe(1).enviarPrivateReply).not.toHaveBeenCalled();
  });
});

let pRutas: ReturnType<typeof contextoPrueba>;
vi.mock("@/lib/dependencias", () => ({ obtenerContexto: () => pRutas.ctx }));

describe("rutas de cron", () => {
  beforeEach(() => {
    pRutas = contextoPrueba();
    vi.stubEnv("CRON_SECRET", "secreto-cron");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("revisar-pendientes exige Authorization: Bearer CRON_SECRET", async () => {
    const { GET } = await import("@/app/api/cron/revisar-pendientes/route");
    expect((await GET(new Request("https://x.test/api/cron/revisar-pendientes"))).status).toBe(401);
    expect((await GET(new Request("https://x.test", { headers: { authorization: "Bearer otro" } }))).status).toBe(401);
    const ok = await GET(new Request("https://x.test", { headers: { authorization: "Bearer secreto-cron" } }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, revisados: 0 });
  });

  it("sin CRON_SECRET configurado nadie entra", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const { GET } = await import("@/app/api/cron/refrescar-token/route");
    expect((await GET(new Request("https://x.test", { headers: { authorization: "Bearer " } }))).status).toBe(401);
  });
});
