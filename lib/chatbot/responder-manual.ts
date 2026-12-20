import type { Cuenta, Repositorio } from "@/lib/db/tipos";
import type { ClienteInstagram } from "@/lib/instagram/tipos";
import { anotarEstadoToken, clasificarError } from "@/lib/motor/errores";
import { describirError } from "@/lib/motor/procesar-comentario";
import { horasDePausa, horasDespues, VENTANA_24H_MS } from "./procesar-mensaje";

export const MAX_TEXTO_MANUAL = 1000;

export type ResultadoManual = { ok: true; pausadoHasta: string } | { ok: false; error: string };

/**
 * Respuesta escrita desde el panel. Igual que contestar desde Instagram: solo dentro de las 24 h
 * desde el último mensaje de la persona (regla de Meta) y pausa el bot de esa conversación.
 * El mensaje se guarda antes de enviar para reconocer su eco y no tomarlo como "respuesta a mano
 * desde Instagram".
 */
export async function responderDesdePanel(
  deps: { repo: Repositorio; cliente: ClienteInstagram; cuenta: Cuenta; pausaBotHoras: number; ahora?: () => Date },
  conversacionId: number,
  textoCrudo: string,
): Promise<ResultadoManual> {
  const { repo, cuenta, cliente } = deps;
  const ahora = deps.ahora?.() ?? new Date();
  const texto = textoCrudo.trim();
  if (!texto) return { ok: false, error: "Escribe un mensaje." };
  if (texto.length > MAX_TEXTO_MANUAL) return { ok: false, error: `Máximo ${MAX_TEXTO_MANUAL} caracteres.` };

  const conv = await repo.obtenerConversacion(conversacionId);
  if (!conv || conv.cuenta_id !== cuenta.id) return { ok: false, error: "Conversación no encontrada." };
  const ultimo = conv.ultimo_mensaje_usuario ? new Date(conv.ultimo_mensaje_usuario) : null;
  if (!ultimo || ahora.getTime() - ultimo.getTime() > VENTANA_24H_MS) {
    return {
      ok: false,
      error: "Pasaron más de 24 h desde su último mensaje: Instagram no permite escribirle hasta que vuelva a escribir.",
    };
  }

  const id = await repo.insertarMensaje({
    cuenta_id: cuenta.id,
    conversacion_id: conv.id,
    mid: null,
    direccion: "saliente",
    origen: "panel",
    texto,
    estado: "enviando",
    fecha: ahora.toISOString(),
  });

  try {
    const r = await cliente.enviarMensaje({ igUserId: cuenta.ig_user_id, recipientId: conv.ig_scoped_id, texto });
    if (id !== null) await repo.actualizarMensaje(id, { estado: "enviado", mid: r.messageId });
    await anotarEstadoToken({ repo, cuenta, ahora: deps.ahora }, null);
  } catch (error) {
    const msg = describirError(error);
    if (id !== null) await repo.actualizarMensaje(id, { estado: "error", error: msg });
    await anotarEstadoToken({ repo, cuenta, ahora: deps.ahora }, { tipo: clasificarError(error), mensaje: msg });
    return { ok: false, error: `Instagram no aceptó el mensaje: ${msg}` };
  }

  const pausadoHasta = horasDespues(ahora, horasDePausa(cuenta, deps.pausaBotHoras));
  await repo.actualizarConversacion(conv.id, {
    bot_pausado_hasta: pausadoHasta,
    ultimo_mensaje_texto: texto,
    ultimo_mensaje_en: ahora.toISOString(),
  });
  return { ok: true, pausadoHasta };
}
