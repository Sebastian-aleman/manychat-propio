import { sinAlertas, type Alertador } from "@/lib/alertas";
import type { Cuenta, NuevoContacto, Repositorio } from "@/lib/db/tipos";
import type { EventoComentario } from "@/lib/instagram/webhook";
import { ErrorApiInstagram, type ClienteInstagram } from "@/lib/instagram/tipos";
import { anotarEstadoToken, clasificarError, esLimiteDeUso, proximoReintento } from "./errores";
import { armarMensajeBoton, armarMensajeDm, elegirRespuestaPublica, linksDeRegla, llenarPlantilla, payloadKit } from "./plantilla";
import type { Boton } from "@/lib/instagram/tipos";
import { buscarRegla } from "./reglas";

/** Meta solo permite la private reply hasta 7 días después del comentario. */
export const VENTANA_PRIVATE_REPLY_MS = 7 * 24 * 60 * 60 * 1000;

export interface DependenciasMotor {
  repo: Repositorio;
  /** Cliente autenticado con el token de `cuenta`. */
  cliente: ClienteInstagram;
  /** Cuenta que recibió el comentario. */
  cuenta: Cuenta;
  alertar?: Alertador;
  ahora?: () => Date;
  /** Base pública de la app para los links de archivos (APP_URL). Sin ella, el DM sale sin el link. */
  urlBase?: string | null;
  /** Número al azar en [0, 1) para elegir la variante de la respuesta pública. */
  aleatorio?: () => number;
}

export type ResultadoProceso =
  | { tipo: "propio" }
  | { tipo: "duplicado" }
  | { tipo: "expirado" }
  | { tipo: "sin_coincidencia" }
  | { tipo: "repetido"; reglaId: number }
  | { tipo: "enviado"; reglaId: number; mensaje: string; respuestaPublica: "omitida" | "enviada" | "error" }
  | { tipo: "reintentar"; reglaId: number; error: string; proximoIntento: string; limiteDeUso: boolean }
  | { tipo: "error"; reglaId: number; error: string };

/** La lista de contactos no debe tumbar un envío que ya salió. */
export async function registrarContactoSinFallar(repo: Repositorio, c: NuevoContacto): Promise<void> {
  try {
    await repo.registrarContacto(c);
  } catch (error) {
    console.error("[contactos] no se pudo registrar", c.ig_user_id, describirError(error));
  }
}

/** Error de parámetro inválido (código 100): Meta rechazó el formato del mensaje, no se envió nada. */
function plantillaRechazada(error: unknown): boolean {
  return error instanceof ErrorApiInstagram && error.status === 400 && error.codigo === 100;
}

export function describirError(error: unknown): string {
  if (error instanceof ErrorApiInstagram) {
    const partes = [`HTTP ${error.status}`];
    if (error.codigo !== undefined) partes.push(`code ${error.codigo}`);
    if (error.subcodigo !== undefined) partes.push(`subcode ${error.subcodigo}`);
    return `${error.message} (${partes.join(", ")})`;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

export async function procesarComentario(
  evento: EventoComentario,
  deps: DependenciasMotor,
): Promise<ResultadoProceso> {
  const { repo, cuenta } = deps;
  const igUserId = cuenta.ig_user_id;

  // 1. Ignorar comentarios de mi propia cuenta (incluye mis respuestas públicas).
  if (evento.autorId && (evento.autorId === igUserId || evento.autorId === evento.cuentaId)) {
    return { tipo: "propio" };
  }

  // 2. Evitar duplicados: se reclama el comment_id antes de hacer nada (UNIQUE en BD).
  const reclamado = await repo.reclamarComentario({
    cuenta_id: cuenta.id,
    comment_id: evento.commentId,
    media_id: evento.mediaId,
    ig_user_id: evento.autorId,
    username: evento.username,
    texto: evento.texto,
    fecha_comentario: evento.fecha ? evento.fecha.toISOString() : null,
  });
  if (!reclamado) return { tipo: "duplicado" };

  return ejecutarComentario(evento, deps);
}

/**
 * Todo lo que va después de reclamar el comment_id: 7 días, regla, DM, respuesta pública, log.
 * Lo usa también el cron de pendientes, que reclama por su cuenta (ver reclamarPendiente).
 */
export async function ejecutarComentario(
  evento: EventoComentario,
  deps: DependenciasMotor,
): Promise<ResultadoProceso> {
  const { repo, cliente, cuenta } = deps;
  const igUserId = cuenta.ig_user_id;
  const ahora = deps.ahora?.() ?? new Date();

  // 3. Máximo 7 días desde el comentario.
  if (evento.fecha && ahora.getTime() - evento.fecha.getTime() > VENTANA_PRIVATE_REPLY_MS) {
    await repo.marcarComentario(evento.commentId, "expirado");
    return { tipo: "expirado" };
  }

  // 4. Buscar regla.
  const regla = buscarRegla(await repo.reglasActivas(cuenta.id), evento.texto, evento.mediaId);
  if (!regla) {
    await repo.marcarComentario(evento.commentId, "sin_coincidencia");
    return { tipo: "sin_coincidencia" };
  }

  // 5. No repetir: la misma persona ya recibió esta regla (por otro comentario).
  if (regla.no_repetir !== false && evento.autorId && (await repo.yaRecibioRegla(cuenta.id, regla.id, evento.autorId))) {
    await repo.marcarComentario(evento.commentId, "repetido", regla.id);
    return { tipo: "repetido", reglaId: regla.id };
  }

  const kit = armarMensajeDm(regla, evento.username, deps.urlBase);
  const { archivoSinLink } = kit;
  if (archivoSinLink) {
    console.error(`[motor] la regla ${regla.id} tiene archivo pero falta APP_URL: el DM sale sin el link`);
    await (deps.alertar ?? sinAlertas)({
      tipo: "envio_fallido",
      cuenta: cuenta.nombre,
      mensaje: `La regla "${regla.palabra_clave}" tiene un archivo pero falta APP_URL: el DM del comentario ${evento.commentId} salió sin el link de descarga.`,
    });
  }
  const plantillaPublica = elegirRespuestaPublica(regla, deps.aleatorio ?? Math.random);
  const respuestaPublica = plantillaPublica
    ? llenarPlantilla(plantillaPublica, { username: evento.username, link: linksDeRegla(regla, deps.urlBase).link })
    : null;
  const intento = (await repo.contarEnvios(evento.commentId)) + 1;
  // Un reintento nunca manda una segunda private reply (regla 1 de Meta).
  if (intento > 1 && (await repo.existeEnvioExitoso(evento.commentId))) {
    await repo.marcarComentario(evento.commentId, "enviado", regla.id, null);
    return { tipo: "duplicado" };
  }

  // 6. Private reply: una por comentario. Si falla, solo se reintenta (más tarde, desde la cola)
  //    cuando Meta la rechazó con un error temporal: así nunca salen dos.
  let messageId: string | null = null;
  let errorDm: string | null = null;
  let tipoError: ReturnType<typeof clasificarError> | null = null;
  let limiteDeUso = false;
  // Con botón: primero "Toca aquí y te lo paso"; el kit sale al tocarlo (ver lib/chatbot/kit.ts).
  let texto = kit.texto;
  let boton: Boton | undefined;
  if (regla.con_boton) {
    const b = armarMensajeBoton(regla, evento.username);
    texto = b.texto;
    boton = { titulo: b.boton, payload: payloadKit(regla.id, evento.commentId) };
  }
  try {
    const r = await cliente.enviarPrivateReply({ igUserId, commentId: evento.commentId, texto, boton });
    messageId = r.messageId;
  } catch (error) {
    if (boton && plantillaRechazada(error)) {
      // Meta no aceptó el botón (p. ej. no admite plantillas en esa respuesta): como NO se mandó
      // nada, se manda el kit directo en la misma (única) private reply.
      console.warn(`[motor] regla ${regla.id}: Meta rechazó el botón (${describirError(error)}); se manda el kit directo`);
      texto = kit.texto;
      boton = undefined;
      try {
        const r = await cliente.enviarPrivateReply({ igUserId, commentId: evento.commentId, texto });
        messageId = r.messageId;
        error = null;
      } catch (error2) {
        error = error2;
      }
    }
    if (error !== null) {
      errorDm = describirError(error);
      tipoError = clasificarError(error);
      limiteDeUso = esLimiteDeUso(error);
    }
  }
  const mensaje = boton ? `${texto}\n[Botón: ${boton.titulo}]` : texto;
  await anotarEstadoToken(deps, tipoError ? { tipo: tipoError, mensaje: errorDm! } : null);

  // 7. Respuesta pública opcional (solo si el DM salió).
  let estadoPublica: "omitida" | "enviada" | "error" = "omitida";
  let errorPublica: string | null = null;
  if (!errorDm && respuestaPublica) {
    try {
      await cliente.responderComentario({ commentId: evento.commentId, texto: respuestaPublica });
      estadoPublica = "enviada";
    } catch (error) {
      estadoPublica = "error";
      errorPublica = describirError(error);
    }
  }

  // 8. Registrar resultado.
  await repo.registrarEnvio({
    cuenta_id: cuenta.id,
    comment_id: evento.commentId,
    media_id: evento.mediaId,
    regla_id: regla.id,
    ig_user_id: evento.autorId,
    username: evento.username,
    mensaje,
    estado: errorDm ? "error" : "enviado",
    error: errorDm,
    message_id: messageId,
    respuesta_publica: respuestaPublica,
    respuesta_publica_estado: estadoPublica,
    respuesta_publica_error: errorPublica,
    intento,
    error_tipo: tipoError,
    tipo: "private_reply",
  });

  if (!errorDm) {
    await repo.marcarComentario(evento.commentId, "enviado", regla.id);
    if (evento.autorId) {
      await registrarContactoSinFallar(repo, {
        cuenta_id: cuenta.id,
        ig_user_id: evento.autorId,
        username: evento.username,
        origen: "comentario",
        regla_id: regla.id,
        media_id: evento.mediaId,
        fecha: ahora.toISOString(),
      });
    }
    return { tipo: "enviado", reglaId: regla.id, mensaje, respuestaPublica: estadoPublica };
  }

  // 9. Error temporal → a la cola, si quedan reintentos y no se pasa de los 7 días.
  const proximo = tipoError === "temporal" ? proximoReintento(intento, ahora) : null;
  const limite7Dias = evento.fecha ? evento.fecha.getTime() + VENTANA_PRIVATE_REPLY_MS : Infinity;
  if (proximo && proximo.getTime() < limite7Dias) {
    await repo.marcarComentario(evento.commentId, "reintentar", regla.id, proximo);
    console.warn(`[motor] ${evento.commentId}: error temporal (intento ${intento}), se reintenta ${proximo.toISOString()}`);
    return { tipo: "reintentar", reglaId: regla.id, error: errorDm, proximoIntento: proximo.toISOString(), limiteDeUso };
  }

  await repo.marcarComentario(evento.commentId, "error", regla.id, null);
  if (tipoError !== "token") {
    const detalle =
      tipoError === "incierto"
        ? " No hubo respuesta de Meta: puede que sí haya llegado. Revísalo antes de usar Reintentar en Envíos."
        : tipoError === "temporal"
          ? ` Se agotaron los reintentos (${intento} intentos).`
          : "";
    await (deps.alertar ?? sinAlertas)({
      tipo: "envio_fallido",
      cuenta: cuenta.nombre,
      mensaje: `No se pudo mandar el DM del comentario ${evento.commentId} (@${evento.username ?? "?"}): ${errorDm}.${detalle}`,
    });
  }
  return { tipo: "error", reglaId: regla.id, error: errorDm };
}

/**
 * Procesa varios eventos. Un fallo en uno (API, BD, lo que sea) se registra en consola
 * y no impide procesar los demás ni tumba el webhook.
 */
export async function procesarComentarios(
  eventos: EventoComentario[],
  deps: DependenciasMotor,
): Promise<ResultadoProceso[]> {
  const resultados: ResultadoProceso[] = [];
  for (const evento of eventos) {
    try {
      const r = await procesarComentario(evento, deps);
      console.log("[motor]", evento.commentId, r.tipo);
      resultados.push(r);
    } catch (error) {
      console.error("[motor] fallo procesando", evento.commentId, describirError(error));
    }
  }
  return resultados;
}
