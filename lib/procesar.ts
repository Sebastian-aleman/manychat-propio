import { procesarMensaje } from "@/lib/chatbot/procesar-mensaje";
import type { Cuenta } from "@/lib/db/tipos";
import type { Contexto } from "@/lib/dependencias";
import type { EventoComentario, EventoMensaje } from "@/lib/instagram/webhook";
import { describirError, procesarComentarios } from "@/lib/motor/procesar-comentario";

export interface EventosWebhook {
  comentarios: EventoComentario[];
  mensajes: EventoMensaje[];
}

/** Agrupa por la cuenta que recibió el evento (entry.id), conservando el orden. */
function agruparPorCuenta(eventos: EventosWebhook): Map<string, EventosWebhook> {
  const grupos = new Map<string, EventosWebhook>();
  const grupo = (id: string) => {
    if (!grupos.has(id)) grupos.set(id, { comentarios: [], mensajes: [] });
    return grupos.get(id)!;
  };
  for (const c of eventos.comentarios) {
    if (c.cuentaId) grupo(c.cuentaId).comentarios.push(c);
    else console.warn("[ruteo] comentario sin entry.id, se ignora");
  }
  for (const m of eventos.mensajes) {
    if (m.cuentaId) grupo(m.cuentaId).mensajes.push(m);
    else console.warn("[ruteo] mensaje sin entry.id, se ignora");
  }
  return grupos;
}

async function procesarMensajes(mensajes: EventoMensaje[], cuenta: Cuenta, ctx: Contexto): Promise<void> {
  const cliente = ctx.crearCliente(cuenta);
  for (const m of mensajes) {
    try {
      const r = await procesarMensaje(m, {
        repo: ctx.repo,
        cliente,
        cuenta,
        n8n: ctx.n8n,
        alertar: ctx.alertar,
        ahora: ctx.ahora,
        pausaBotHoras: ctx.pausaBotHoras,
        esperaEcoMs: ctx.esperaEcoMs,
        urlBase: ctx.urlBase,
      });
      console.log("[chatbot]", m.mid, r.tipo);
    } catch (error) {
      console.error("[chatbot] fallo procesando", m.mid, describirError(error));
    }
  }
}

/**
 * Punto de entrada del procesamiento en segundo plano (llamado desde el webhook).
 * Rutea cada evento a su cuenta por entry.id; si la cuenta no existe o está inactiva,
 * se ignora y se deja en el log.
 */
export async function procesarEventos(eventos: EventosWebhook, ctx: Contexto): Promise<void> {
  for (const [igId, grupo] of agruparPorCuenta(eventos)) {
    const total = grupo.comentarios.length + grupo.mensajes.length;
    try {
      const cuenta = await ctx.repo.obtenerCuentaPorIgId(igId);
      if (!cuenta) {
        console.warn(`[ruteo] cuenta desconocida ${igId}: se ignoran ${total} evento(s)`);
        continue;
      }
      if (!cuenta.activa) {
        console.warn(`[ruteo] cuenta inactiva ${igId} (${cuenta.nombre}): se ignoran ${total} evento(s)`);
        continue;
      }
      if (grupo.comentarios.length) {
        await procesarComentarios(grupo.comentarios, {
          repo: ctx.repo,
          cliente: ctx.crearCliente(cuenta),
          cuenta,
          alertar: ctx.alertar,
          ahora: ctx.ahora,
          urlBase: ctx.urlBase,
        });
      }
      if (grupo.mensajes.length) await procesarMensajes(grupo.mensajes, cuenta, ctx);
    } catch (error) {
      console.error(`[ruteo] fallo procesando eventos de ${igId}`, describirError(error));
    }
  }
}
