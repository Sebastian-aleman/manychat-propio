import type { Alertador } from "@/lib/alertas";
import type { Cuenta, Repositorio, TipoError } from "@/lib/db/tipos";
import { ErrorApiInstagram } from "@/lib/instagram/tipos";

/** Códigos de límite de uso de la Graph API (rate limit). */
const CODIGOS_LIMITE = new Set([4, 17, 32, 613]);
/** Códigos que Meta documenta como temporales ("vuelve a intentarlo"). */
const CODIGOS_TEMPORALES = new Set([1, 2, ...CODIGOS_LIMITE]);

/**
 * ¿Se puede reintentar un envío fallido sin riesgo de mandar dos veces?
 * - temporal: Meta respondió con un error temporal o de límite → no se mandó nada; se reintenta.
 * - token: el token no sirve (código 190 o HTTP 401) → no se reintenta; alerta de token.
 * - incierto: no hubo respuesta (timeout, red caída) → puede que SÍ haya llegado: no se reintenta
 *   solo (regla de Meta: 1 private reply por comentario); el botón Reintentar pide confirmación.
 * - definitivo: Meta lo rechazó por otra razón (permiso, usuario no disponible…) → no se reintenta.
 */
export function clasificarError(error: unknown): TipoError {
  if (!(error instanceof ErrorApiInstagram)) return "incierto";
  if (error.status === 0) return "incierto";
  if (error.codigo === 190 || error.status === 401) return "token";
  if (error.status === 429 || (error.codigo !== undefined && CODIGOS_TEMPORALES.has(error.codigo))) return "temporal";
  // Un 5xx sin el error de la Graph API (p. ej. un proxy de Meta caído) no dice si se procesó.
  if (error.status >= 500) return "incierto";
  return "definitivo";
}

/** ¿Es un error de límite de uso? (la cola deja de mandar a esa cuenta en esa corrida) */
export function esLimiteDeUso(error: unknown): boolean {
  return error instanceof ErrorApiInstagram && (error.status === 429 || (error.codigo !== undefined && CODIGOS_LIMITE.has(error.codigo)));
}

/** Espera antes de cada reintento automático (minutos). El largo de la lista es el máximo de reintentos. */
export const ESPERAS_REINTENTO_MIN = [2, 10, 30, 120, 360];

/** Cuándo reintentar tras el intento `intento` (1 = el primero), o null si ya no quedan. */
export function proximoReintento(intento: number, ahora: Date): Date | null {
  const minutos = ESPERAS_REINTENTO_MIN[intento - 1];
  return minutos === undefined ? null : new Date(ahora.getTime() + minutos * 60_000);
}

/** No repetir la alerta de token de la misma cuenta antes de esto. */
export const SILENCIO_ALERTA_TOKEN_MS = 6 * 60 * 60 * 1000;

/**
 * Registra el estado del token tras una llamada a Meta: error de token → se guarda y se alerta
 * (como mucho una vez cada 6 h por cuenta); éxito → se limpia el error si había uno.
 * Nunca lanza.
 */
export async function anotarEstadoToken(
  deps: { repo: Repositorio; cuenta: Cuenta; alertar?: Alertador; ahora?: () => Date },
  error: { tipo: TipoError; mensaje: string } | null,
): Promise<void> {
  const { repo, cuenta } = deps;
  const ahora = deps.ahora?.() ?? new Date();
  try {
    if (!error) {
      if (cuenta.token_error) {
        await repo.marcarErrorToken(cuenta.id, null, null);
        cuenta.token_error = null;
        cuenta.token_error_en = null;
      }
      return;
    }
    if (error.tipo !== "token") return;
    const anterior = cuenta.token_error_en ? new Date(cuenta.token_error_en) : null;
    const toca = !anterior || ahora.getTime() - anterior.getTime() >= SILENCIO_ALERTA_TOKEN_MS;
    const alertadoEn = toca ? ahora : anterior;
    await repo.marcarErrorToken(cuenta.id, error.mensaje, alertadoEn);
    cuenta.token_error = error.mensaje;
    cuenta.token_error_en = alertadoEn?.toISOString() ?? null;
    if (toca) {
      await deps.alertar?.({
        tipo: "token_invalido",
        cuenta: cuenta.nombre,
        mensaje: `Meta rechazó el token de la cuenta (${error.mensaje}). Vuelve a conectarla en Cuentas.`,
      });
    }
  } catch (e) {
    console.error("[token] no se pudo anotar el estado del token", e instanceof Error ? e.message : e);
  }
}
