import type { ComentarioPendiente, Cuenta } from "@/lib/db/tipos";
import type { Contexto } from "@/lib/dependencias";
import type { EventoComentario } from "@/lib/instagram/webhook";
import { VENTANA_PRIVATE_REPLY_MS, describirError, ejecutarComentario } from "@/lib/motor/procesar-comentario";

/** Un comentario se considera atorado si lleva más de esto en "pendiente". */
export const PENDIENTE_ATORADO_MS = 10 * 60 * 1000;
/** Reprocesos máximos antes de darlo por perdido. */
export const MAX_INTENTOS = 3;

export type AccionPendiente = "reprocesado" | "ya_enviado" | "expirado" | "sin_intentos" | "cuenta_inactiva" | "fallo" | "tomado";

export interface ResultadoPendiente {
  comment_id: string;
  cuenta_id: number;
  accion: AccionPendiente;
  resultado?: string;
}

function aEvento(p: ComentarioPendiente, cuenta: Cuenta): EventoComentario {
  return {
    commentId: p.comment_id,
    texto: p.texto,
    mediaId: p.media_id,
    mediaProductType: null,
    autorId: p.ig_user_id,
    username: p.username,
    parentId: null,
    cuentaId: cuenta.ig_user_id,
    fecha: new Date(p.fecha_comentario ?? p.creado_en),
  };
}

/**
 * Cada 15 min (lo dispara n8n). Comentarios en "pendiente" por más de 10 min (la función murió a mitad):
 *  - si ya hay un envío exitoso para ese comment_id → NO se reenvía; se marca "enviado";
 *  - si pasaron más de 7 días, se agotaron los intentos o la cuenta ya no está activa → "error";
 *  - si no, se reprocesa (una sola vez por corrida, con reclamo atómico para no duplicar).
 * Si encontró pendientes, manda una alerta por cuenta con el resumen.
 */
export async function revisarPendientes(ctx: Contexto): Promise<ResultadoPendiente[]> {
  const ahora = ctx.ahora();
  const limite = new Date(ahora.getTime() - PENDIENTE_ATORADO_MS);
  const pendientes = await ctx.repo.comentariosPendientes(limite);
  const cuentas = new Map<number, Cuenta | null>();
  const resultados: ResultadoPendiente[] = [];

  for (const p of pendientes) {
    const anotar = (accion: AccionPendiente, resultado?: string) =>
      resultados.push({ comment_id: p.comment_id, cuenta_id: p.cuenta_id, accion, resultado });

    try {
      if (!cuentas.has(p.cuenta_id)) cuentas.set(p.cuenta_id, await ctx.repo.obtenerCuentaPorId(p.cuenta_id));
      const cuenta = cuentas.get(p.cuenta_id) ?? null;

      // Reclamo atómico: si otra corrida (o el webhook) lo tomó, no se toca.
      if (!(await ctx.repo.reclamarPendiente(p.comment_id, limite, p.intentos))) {
        anotar("tomado");
        continue;
      }

      if (await ctx.repo.existeEnvioExitoso(p.comment_id)) {
        await ctx.repo.marcarComentario(p.comment_id, "enviado");
        anotar("ya_enviado");
        continue;
      }

      const fecha = new Date(p.fecha_comentario ?? p.creado_en);
      let motivo: AccionPendiente | null = null;
      if (!cuenta || !cuenta.activa) motivo = "cuenta_inactiva";
      else if (ahora.getTime() - fecha.getTime() > VENTANA_PRIVATE_REPLY_MS) motivo = "expirado";
      else if (p.intentos >= MAX_INTENTOS) motivo = "sin_intentos";
      if (motivo || !cuenta) {
        await ctx.repo.marcarComentario(p.comment_id, "error");
        anotar(motivo ?? "cuenta_inactiva");
        continue;
      }

      const r = await ejecutarComentario(aEvento(p, cuenta), {
        repo: ctx.repo,
        cliente: ctx.crearCliente(cuenta),
        cuenta,
        alertar: ctx.alertar,
        ahora: ctx.ahora,
        urlBase: ctx.urlBase,
      });
      anotar("reprocesado", r.tipo);
    } catch (error) {
      // Queda en "pendiente"; la próxima corrida lo vuelve a intentar (hasta MAX_INTENTOS).
      console.error(`[pendientes] fallo con ${p.comment_id}`, describirError(error));
      anotar("fallo", describirError(error));
    }
  }

  await alertarResumen(ctx, resultados, cuentas);
  return resultados;
}

async function alertarResumen(
  ctx: Contexto,
  resultados: ResultadoPendiente[],
  cuentas: Map<number, Cuenta | null>,
): Promise<void> {
  const porCuenta = new Map<number, ResultadoPendiente[]>();
  for (const r of resultados) {
    if (r.accion === "tomado") continue;
    porCuenta.set(r.cuenta_id, [...(porCuenta.get(r.cuenta_id) ?? []), r]);
  }
  for (const [cuentaId, lista] of porCuenta) {
    const conteo = new Map<string, number>();
    for (const r of lista) conteo.set(r.accion, (conteo.get(r.accion) ?? 0) + 1);
    const detalle = [...conteo].map(([accion, n]) => `${accion}: ${n}`).join(", ");
    const errores = lista.filter((r) => ["expirado", "sin_intentos", "cuenta_inactiva"].includes(r.accion));
    await ctx.alertar({
      tipo: "comentarios_pendientes",
      cuenta: cuentas.get(cuentaId)?.nombre ?? `cuenta ${cuentaId}`,
      mensaje:
        `${lista.length} comentario(s) atorados en "pendiente" (${detalle}).` +
        (errores.length ? ` Marcados como error: ${errores.map((r) => r.comment_id).join(", ")}.` : ""),
    });
  }
}
