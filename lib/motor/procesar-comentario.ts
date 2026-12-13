import { sinAlertas, type Alertador } from "@/lib/alertas";
import type { Cuenta, Repositorio } from "@/lib/db/tipos";
import type { EventoComentario } from "@/lib/instagram/webhook";
import { ErrorApiInstagram, type ClienteInstagram } from "@/lib/instagram/tipos";
import { armarMensajeDm, llenarPlantilla } from "./plantilla";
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
}

export type ResultadoProceso =
  | { tipo: "propio" }
  | { tipo: "duplicado" }
  | { tipo: "expirado" }
  | { tipo: "sin_coincidencia" }
  | { tipo: "enviado"; reglaId: number; mensaje: string; respuestaPublica: "omitida" | "enviada" | "error" }
  | { tipo: "error"; reglaId: number; error: string };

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

  const vars = { username: evento.username, link: regla.link };
  const { texto: mensaje, archivoSinLink } = armarMensajeDm(regla, evento.username, deps.urlBase);
  if (archivoSinLink) {
    console.error(`[motor] la regla ${regla.id} tiene archivo pero falta APP_URL: el DM sale sin el link`);
    await (deps.alertar ?? sinAlertas)({
      tipo: "envio_fallido",
      cuenta: cuenta.nombre,
      mensaje: `La regla "${regla.palabra_clave}" tiene un archivo pero falta APP_URL: el DM del comentario ${evento.commentId} salió sin el link de descarga.`,
    });
  }
  const respuestaPublica = regla.respuesta_publica ? llenarPlantilla(regla.respuesta_publica, vars) : null;

  // 5. Private reply (una sola, sin reintentos automáticos).
  let messageId: string | null = null;
  let errorDm: string | null = null;
  try {
    const r = await cliente.enviarPrivateReply({ igUserId, commentId: evento.commentId, texto: mensaje });
    messageId = r.messageId;
  } catch (error) {
    errorDm = describirError(error);
  }

  // 6. Respuesta pública opcional (solo si el DM salió).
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

  // 7. Registrar resultado.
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
  });
  await repo.marcarComentario(evento.commentId, errorDm ? "error" : "enviado", regla.id);

  if (errorDm) {
    await (deps.alertar ?? sinAlertas)({
      tipo: "envio_fallido",
      cuenta: cuenta.nombre,
      mensaje: `No se pudo mandar el DM del comentario ${evento.commentId} (@${evento.username ?? "?"}): ${errorDm}`,
    });
  }

  if (errorDm) return { tipo: "error", reglaId: regla.id, error: errorDm };
  return { tipo: "enviado", reglaId: regla.id, mensaje, respuestaPublica: estadoPublica };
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
