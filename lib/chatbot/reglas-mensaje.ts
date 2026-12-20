import { sinAlertas } from "@/lib/alertas";
import type { Conversacion, Regla } from "@/lib/db/tipos";
import type { EventoMensaje } from "@/lib/instagram/webhook";
import type { Boton } from "@/lib/instagram/tipos";
import { anotarEstadoToken, clasificarError } from "@/lib/motor/errores";
import {
  MENSAJE_SEGUIR,
  armarMensajeBoton,
  armarMensajeDm,
  payloadKit,
  type leerPayloadKit,
} from "@/lib/motor/plantilla";
import { describirError } from "@/lib/motor/procesar-comentario";
import type { DependenciasChatbot } from "./procesar-mensaje";

/** Correo dentro de un texto (el primero). */
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/i;

export function extraerEmail(texto: string | null | undefined): string | null {
  const m = texto ? EMAIL.exec(texto) : null;
  return m ? m[0].toLowerCase() : null;
}

export type ResultadoRegla =
  | { tipo: "regla"; reglaId: number; estado: "enviado" | "error"; error?: string }
  | { tipo: "kit"; reglaId: number; estado: "entregado" | "ya_entregado" | "pide_seguir" | "error" | "sin_regla"; error?: string };

/**
 * Envía un DM normal (dentro de las 24 h: la persona acaba de escribir) y lo registra: el mensaje
 * en la conversación (antes de enviar, para reconocer su eco) y el envío en envios_dm.
 */
async function enviarYRegistrar(
  deps: DependenciasChatbot,
  conv: Conversacion,
  regla: Regla,
  p: { texto: string; boton?: Boton; tipo: "dm" | "kit"; commentId: string | null; mediaId: string | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { repo, cuenta, cliente } = deps;
  const ahora = deps.ahora?.() ?? new Date();
  const registrado = p.boton ? `${p.texto}\n[Botón: ${p.boton.titulo}]` : p.texto;
  const idSaliente = await repo.insertarMensaje({
    cuenta_id: cuenta.id,
    conversacion_id: conv.id,
    mid: null,
    direccion: "saliente",
    origen: "regla",
    texto: registrado,
    estado: "enviando",
    fecha: ahora.toISOString(),
  });

  let messageId: string | null = null;
  let error: string | null = null;
  let tipoError: ReturnType<typeof clasificarError> | null = null;
  try {
    messageId = (await cliente.enviarMensaje({ igUserId: cuenta.ig_user_id, recipientId: conv.ig_scoped_id, texto: p.texto, boton: p.boton }))
      .messageId;
  } catch (e) {
    error = describirError(e);
    tipoError = clasificarError(e);
  }
  await anotarEstadoToken(deps, tipoError ? { tipo: tipoError, mensaje: error! } : null);
  if (idSaliente !== null) await repo.actualizarMensaje(idSaliente, error ? { estado: "error", error } : { estado: "enviado", mid: messageId });
  await repo.registrarEnvio({
    cuenta_id: cuenta.id,
    comment_id: p.commentId,
    media_id: p.mediaId,
    regla_id: regla.id,
    ig_user_id: conv.ig_scoped_id,
    username: conv.username,
    mensaje: registrado,
    estado: error ? "error" : "enviado",
    error,
    message_id: messageId,
    respuesta_publica: null,
    respuesta_publica_estado: "omitida",
    respuesta_publica_error: null,
    error_tipo: tipoError,
    tipo: p.tipo,
  });
  if (error) {
    if (tipoError !== "token") {
      await (deps.alertar ?? sinAlertas)({
        tipo: "envio_fallido",
        cuenta: cuenta.nombre,
        mensaje: `No se pudo mandar ${p.tipo === "kit" ? "el kit" : "el DM"} de la regla "${regla.palabra_clave}" a ${conv.username ? `@${conv.username}` : conv.ig_scoped_id}: ${error}`,
      });
    }
    return { ok: false, error };
  }
  await repo.actualizarConversacion(conv.id, { ultimo_mensaje_texto: registrado, ultimo_mensaje_en: ahora.toISOString() });
  return { ok: true };
}

/**
 * Regla disparada por un DM con palabra clave, una respuesta a historia o una mención en
 * historia. Con botón manda primero el mensaje con botón; si no, el kit directo.
 */
export async function enviarPorRegla(deps: DependenciasChatbot, conv: Conversacion, regla: Regla): Promise<ResultadoRegla> {
  let texto: string;
  let boton: Boton | undefined;
  if (regla.con_boton) {
    const b = armarMensajeBoton(regla, conv.username);
    texto = b.texto;
    boton = { titulo: b.boton, payload: payloadKit(regla.id, null) };
  } else {
    texto = armarMensajeDm(regla, conv.username, deps.urlBase).texto;
  }
  const r = await enviarYRegistrar(deps, conv, regla, { texto, boton, tipo: "dm", commentId: null, mediaId: null });
  return r.ok ? { tipo: "regla", reglaId: regla.id, estado: "enviado" } : { tipo: "regla", reglaId: regla.id, estado: "error", error: r.error };
}

/**
 * La persona tocó el botón: se entrega el kit (una vez por comentario/regla). Con "pedir que siga
 * la cuenta" se mira is_user_follow_business; si Meta no lo da (null), se entrega igual.
 */
export async function entregarKit(
  deps: DependenciasChatbot,
  conv: Conversacion,
  kit: NonNullable<ReturnType<typeof leerPayloadKit>>,
  evento: EventoMensaje,
): Promise<ResultadoRegla> {
  const { repo, cuenta, cliente } = deps;
  const regla = await repo.obtenerRegla(cuenta.id, kit.reglaId);
  if (!regla) return { tipo: "kit", reglaId: kit.reglaId, estado: "sin_regla" };
  if (await repo.kitEntregado(cuenta.id, regla.id, conv.ig_scoped_id, kit.commentId)) {
    return { tipo: "kit", reglaId: regla.id, estado: "ya_entregado" };
  }

  if (regla.pedir_seguir) {
    let sigue: boolean | null = null;
    try {
      sigue = (await cliente.obtenerPerfil({ igsid: conv.ig_scoped_id })).sigueCuenta;
      await repo.actualizarConversacion(conv.id, { sigue_cuenta: sigue });
    } catch (error) {
      console.warn(`[kit] no se pudo ver si ${conv.ig_scoped_id} sigue la cuenta: ${describirError(error)}`);
    }
    if (sigue === false) {
      const r = await enviarYRegistrarSeguir(deps, conv, regla, evento.payload!);
      return r.ok ? { tipo: "kit", reglaId: regla.id, estado: "pide_seguir" } : { tipo: "kit", reglaId: regla.id, estado: "error", error: r.error };
    }
    if (sigue === null) console.warn(`[kit] Meta no dijo si ${conv.ig_scoped_id} sigue la cuenta: se entrega igual`);
  }

  // El comentario de origen debe existir (envios_dm.comment_id apunta a comentarios_procesados).
  const comentario = kit.commentId ? await repo.obtenerComentario(kit.commentId) : null;
  const r = await enviarYRegistrar(deps, conv, regla, {
    texto: armarMensajeDm(regla, conv.username, deps.urlBase).texto,
    tipo: "kit",
    commentId: comentario?.comment_id ?? null,
    mediaId: comentario?.media_id ?? null,
  });
  return r.ok ? { tipo: "kit", reglaId: regla.id, estado: "entregado" } : { tipo: "kit", reglaId: regla.id, estado: "error", error: r.error };
}

/** "Sigue la cuenta y vuelve a tocar el botón" (no cuenta como envío del kit). */
async function enviarYRegistrarSeguir(deps: DependenciasChatbot, conv: Conversacion, regla: Regla, payload: string) {
  const { repo, cuenta, cliente } = deps;
  const boton = { titulo: armarMensajeBoton(regla, conv.username).boton, payload };
  const id = await repo.insertarMensaje({
    cuenta_id: cuenta.id,
    conversacion_id: conv.id,
    mid: null,
    direccion: "saliente",
    origen: "regla",
    texto: `${MENSAJE_SEGUIR}\n[Botón: ${boton.titulo}]`,
    estado: "enviando",
    fecha: (deps.ahora?.() ?? new Date()).toISOString(),
  });
  try {
    const r = await cliente.enviarMensaje({ igUserId: cuenta.ig_user_id, recipientId: conv.ig_scoped_id, texto: MENSAJE_SEGUIR, boton });
    if (id !== null) await repo.actualizarMensaje(id, { estado: "enviado", mid: r.messageId });
    return { ok: true as const };
  } catch (e) {
    const error = describirError(e);
    if (id !== null) await repo.actualizarMensaje(id, { estado: "error", error });
    return { ok: false as const, error };
  }
}
