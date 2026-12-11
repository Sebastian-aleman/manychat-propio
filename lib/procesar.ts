import type { Contexto } from "@/lib/dependencias";
import type { EventoComentario } from "@/lib/instagram/webhook";
import { describirError, procesarComentarios } from "@/lib/motor/procesar-comentario";

/** Agrupa por la cuenta que recibió el evento (entry.id). */
function agruparPorCuenta<T extends { cuentaId: string | null }>(eventos: T[]): Map<string, T[]> {
  const grupos = new Map<string, T[]>();
  for (const e of eventos) {
    if (!e.cuentaId) {
      console.warn("[ruteo] evento sin entry.id, se ignora");
      continue;
    }
    grupos.set(e.cuentaId, [...(grupos.get(e.cuentaId) ?? []), e]);
  }
  return grupos;
}

/**
 * Punto de entrada del procesamiento en segundo plano (llamado desde el webhook).
 * Rutea cada evento a su cuenta por entry.id; si la cuenta no existe o está inactiva,
 * se ignora y se deja en el log.
 */
export async function procesarEventos(comentarios: EventoComentario[], ctx: Contexto): Promise<void> {
  for (const [igId, eventos] of agruparPorCuenta(comentarios)) {
    try {
      const cuenta = await ctx.repo.obtenerCuentaPorIgId(igId);
      if (!cuenta) {
        console.warn(`[ruteo] cuenta desconocida ${igId}: se ignoran ${eventos.length} evento(s)`);
        continue;
      }
      if (!cuenta.activa) {
        console.warn(`[ruteo] cuenta inactiva ${igId} (${cuenta.nombre}): se ignoran ${eventos.length} evento(s)`);
        continue;
      }
      const cliente = ctx.crearCliente(cuenta);
      await procesarComentarios(eventos, { repo: ctx.repo, cliente, cuenta, alertar: ctx.alertar, ahora: ctx.ahora });
    } catch (error) {
      console.error(`[ruteo] fallo procesando eventos de ${igId}`, describirError(error));
    }
  }
}
