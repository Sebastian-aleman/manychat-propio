import { describe, expect, it, vi } from "vitest";
import { ErrorN8n, TIMEOUT_N8N_MS, crearClienteN8n, type PeticionN8n } from "@/lib/n8n";

const PETICION: PeticionN8n = {
  cuenta_id: 1,
  ig_user_id: "178",
  remitente_id: "IGSID",
  texto: "hola",
  mid: "mid.1",
  fecha: "2026-12-11T12:00:00.000Z",
  historial: [],
};

const responde = (cuerpo: unknown, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo), { status }));

/** fetch que nunca responde, pero respeta la señal de abort (como el fetch real). */
const fetchColgado = vi.fn<typeof fetch>(
  (_url, init) => new Promise((_, rechazar) => init?.signal?.addEventListener("abort", () => rechazar(init.signal!.reason))),
);

describe("cliente de n8n", () => {
  it("el timeout por defecto es de 25 s", () => {
    expect(TIMEOUT_N8N_MS).toBe(25_000);
  });

  it("manda la petición como JSON por POST y devuelve {respuesta, pausar_bot}", async () => {
    const f = responde({ respuesta: "¡Hola!", pausar_bot: true });
    const r = await crearClienteN8n({ fetch: f }).pedirRespuesta("https://n8n.test/webhook/chat", PETICION);
    expect(r).toEqual({ respuesta: "¡Hola!", pausar_bot: true });
    expect(f.mock.calls[0][1]?.method).toBe("POST");
    expect(JSON.parse(f.mock.calls[0][1]?.body as string)).toEqual(PETICION);
  });

  it("pausar_bot es opcional (false por defecto)", async () => {
    expect(await crearClienteN8n({ fetch: responde({ respuesta: "ok" }) }).pedirRespuesta("u", PETICION)).toEqual({
      respuesta: "ok",
      pausar_bot: false,
    });
  });

  it("acepta un arreglo (Respond to Webhook con All Incoming Items)", async () => {
    const r = await crearClienteN8n({ fetch: responde([{ respuesta: "uno" }, { respuesta: "dos" }]) }).pedirRespuesta("u", PETICION);
    expect(r.respuesta).toBe("uno");
  });

  it("si n8n tarda demasiado → ErrorN8n por timeout", async () => {
    const promesa = crearClienteN8n({ fetch: fetchColgado, timeoutMs: 30 }).pedirRespuesta("u", PETICION);
    await expect(promesa).rejects.toBeInstanceOf(ErrorN8n);
    await expect(promesa).rejects.toThrow(/no respondió en 0.03 s/);
  });

  it.each([
    ["HTTP 500", responde("Workflow failed", 500), /HTTP 500/],
    ["no JSON", responde("<html>"), /no devolvió JSON/],
    ["sin respuesta", responde({ text: "hola" }), /"respuesta"/],
    ["pausar_bot inválido", responde({ respuesta: "x", pausar_bot: "si" }), /pausar_bot/],
  ])("%s → ErrorN8n", async (_nombre, f, mensaje) => {
    await expect(crearClienteN8n({ fetch: f }).pedirRespuesta("u", PETICION)).rejects.toThrow(mensaje);
  });
});
