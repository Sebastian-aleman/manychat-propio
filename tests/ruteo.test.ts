import { beforeEach, describe, expect, it, vi } from "vitest";
import { extraerComentarios, extraerMensajes } from "@/lib/instagram/webhook";
import { procesarEventos } from "@/lib/procesar";
import { contextoPrueba } from "./fixtures/contexto";
import { MI_IG_ID, cambioComentario, cuenta, itemMensaje, payloadComentarios, payloadMensajes, regla } from "./fixtures/payloads";

const OTRA_IG_ID = "17841400000000002";

function eventos(payload: Parameters<typeof extraerComentarios>[0]) {
  return { comentarios: extraerComentarios(payload), mensajes: extraerMensajes(payload) };
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("ruteo por cuenta (entry.id)", () => {
  it("cada evento usa la cuenta, el token y las reglas de su entry.id", async () => {
    const p = contextoPrueba({
      cuentas: [cuenta({ id: 1, ig_user_id: MI_IG_ID, nombre: "Yo" }), cuenta({ id: 2, ig_user_id: OTRA_IG_ID, nombre: "Cliente" })],
      reglas: [
        regla({ id: 1, cuenta_id: 1, palabra_clave: "guia", mensaje: "guía de Yo" }),
        regla({ id: 2, cuenta_id: 2, palabra_clave: "guia", mensaje: "guía del Cliente" }),
      ],
    });
    const payload = {
      object: "instagram",
      entry: [
        { id: MI_IG_ID, time: Date.now() / 1000, changes: [cambioComentario({ commentId: "c-yo", texto: "guia" })] },
        { id: OTRA_IG_ID, time: Date.now() / 1000, changes: [cambioComentario({ commentId: "c-cliente", texto: "guia" })] },
      ],
    };

    await procesarEventos(eventos(payload), p.ctx);

    expect(p.clienteDe(1).enviarPrivateReply).toHaveBeenCalledWith(expect.objectContaining({ igUserId: MI_IG_ID, commentId: "c-yo", texto: "guía de Yo" }));
    expect(p.clienteDe(2).enviarPrivateReply).toHaveBeenCalledWith(
      expect.objectContaining({ igUserId: OTRA_IG_ID, commentId: "c-cliente", texto: "guía del Cliente" }),
    );
    expect(p.repo.envios.map((e) => [e.comment_id, e.cuenta_id])).toEqual([
      ["c-yo", 1],
      ["c-cliente", 2],
    ]);
  });

  it("las reglas de otra cuenta no aplican", async () => {
    const p = contextoPrueba({
      cuentas: [cuenta({ id: 1 }), cuenta({ id: 2, ig_user_id: OTRA_IG_ID })],
      reglas: [regla({ cuenta_id: 2 })],
    });
    await procesarEventos(eventos(payloadComentarios()), p.ctx);
    expect(p.clienteDe(1).enviarPrivateReply).not.toHaveBeenCalled();
    expect([...p.repo.comentarios.values()][0]).toMatchObject({ cuenta_id: 1, resultado: "sin_coincidencia" });
  });

  it("cuenta desconocida: se ignora (nada en la base) y queda en el log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const p = contextoPrueba();
    const payload = { object: "instagram", entry: [{ id: "999", time: 1, changes: [cambioComentario()] }] };

    await procesarEventos(eventos(payload), p.ctx);

    expect(p.repo.comentarios.size).toBe(0);
    expect(p.clienteDe(1).enviarPrivateReply).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("cuenta desconocida 999"));
  });

  it("cuenta inactiva: se ignora y queda en el log (también los DMs)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const p = contextoPrueba({ cuentas: [cuenta({ activa: false })] });

    await procesarEventos(eventos(payloadComentarios()), p.ctx);
    await procesarEventos(eventos(payloadMensajes([itemMensaje()])), p.ctx);

    expect(p.repo.comentarios.size).toBe(0);
    expect(p.repo.mensajes).toHaveLength(0);
    expect(p.n8n.pedirRespuesta).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("cuenta inactiva"));
  });

  it("un fallo en una cuenta no impide procesar la otra", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const p = contextoPrueba({
      cuentas: [cuenta({ id: 1 }), cuenta({ id: 2, ig_user_id: OTRA_IG_ID })],
      reglas: [regla({ id: 1, cuenta_id: 1 }), regla({ id: 2, cuenta_id: 2 })],
    });
    const original = p.repo.obtenerCuentaPorIgId.bind(p.repo);
    vi.spyOn(p.repo, "obtenerCuentaPorIgId").mockImplementation(async (id) => {
      if (id === MI_IG_ID) throw new Error("db caída");
      return original(id);
    });
    const payload = {
      object: "instagram",
      entry: [
        { id: MI_IG_ID, time: Date.now() / 1000, changes: [cambioComentario({ commentId: "a" })] },
        { id: OTRA_IG_ID, time: Date.now() / 1000, changes: [cambioComentario({ commentId: "b" })] },
      ],
    };
    await procesarEventos(eventos(payload), p.ctx);
    expect(p.clienteDe(2).enviarPrivateReply).toHaveBeenCalledTimes(1);
  });
});
