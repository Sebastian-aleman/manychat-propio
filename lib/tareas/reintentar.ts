import type { Contexto } from "@/lib/dependencias";
import { VENTANA_PRIVATE_REPLY_MS, ejecutarComentario } from "@/lib/motor/procesar-comentario";

export type ResultadoReintento =
  | "enviado"
  | "error"
  | "en_cola"
  | "ya_enviado"
  | "en_proceso"
  | "expirado"
  | "no_existe"
  | "cuenta_inactiva"
  | "sin_regla"
  | "repetido";

/**
 * Botón "Reintentar" del panel: vuelve a intentar la private reply de un comentario con error.
 * Nunca manda una segunda: si ya hay un envío exitoso no hace nada. Respeta los 7 días.
 */
export async function reintentarComentario(ctx: Contexto, cuentaId: number, commentId: string): Promise<ResultadoReintento> {
  const c = await ctx.repo.obtenerComentario(commentId);
  if (!c || c.cuenta_id !== cuentaId) return "no_existe";
  if (await ctx.repo.existeEnvioExitoso(commentId)) return "ya_enviado";
  if (c.resultado === "pendiente") return "en_proceso";
  const fecha = new Date(c.fecha_comentario ?? c.creado_en);
  if (ctx.ahora().getTime() - fecha.getTime() > VENTANA_PRIVATE_REPLY_MS) return "expirado";
  const cuenta = await ctx.repo.obtenerCuentaPorId(cuentaId);
  if (!cuenta || !cuenta.activa) return "cuenta_inactiva";

  // Se "reclama" otra vez (pendiente) para que la cola no lo tome a la vez.
  await ctx.repo.marcarComentario(commentId, "pendiente", undefined, null);
  const r = await ejecutarComentario(
    {
      commentId,
      texto: c.texto,
      mediaId: c.media_id,
      mediaProductType: null,
      autorId: c.ig_user_id,
      username: c.username,
      parentId: null,
      cuentaId: cuenta.ig_user_id,
      fecha,
    },
    { repo: ctx.repo, cliente: ctx.crearCliente(cuenta), cuenta, alertar: ctx.alertar, ahora: ctx.ahora, urlBase: ctx.urlBase },
  );
  switch (r.tipo) {
    case "enviado":
      return "enviado";
    case "reintentar":
      return "en_cola";
    case "duplicado":
      return "ya_enviado";
    case "sin_coincidencia":
      return "sin_regla";
    case "repetido":
      return "repetido";
    case "expirado":
      return "expirado";
    default:
      return "error";
  }
}
