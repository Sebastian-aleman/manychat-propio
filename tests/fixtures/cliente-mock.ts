import { vi } from "vitest";
import type { ClienteInstagram } from "@/lib/instagram/tipos";

/** Cliente de Instagram falso: todas las llamadas son vi.fn() que responden OK. */
export function clienteMock() {
  return {
    enviarPrivateReply: vi.fn<ClienteInstagram["enviarPrivateReply"]>(async () => ({
      messageId: "mid.prueba",
      recipientId: "990000000000001",
    })),
    enviarMensaje: vi.fn<ClienteInstagram["enviarMensaje"]>(async ({ recipientId }) => ({
      messageId: `mid.bot.${Math.random().toString(36).slice(2)}`,
      recipientId,
    })),
    responderComentario: vi.fn<ClienteInstagram["responderComentario"]>(async () => ({ id: "respuesta.prueba" })),
    listarMedia: vi.fn<ClienteInstagram["listarMedia"]>(async () => []),
    obtenerPerfil: vi.fn<ClienteInstagram["obtenerPerfil"]>(async () => ({
      username: "ana.lopez",
      nombre: "Ana López",
      foto: "https://cdn.test/ana.jpg",
      sigueCuenta: true,
    })),
  } satisfies ClienteInstagram;
}
