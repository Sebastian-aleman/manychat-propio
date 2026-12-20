"use server";

import { redirect } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { obtenerContexto } from "@/lib/dependencias";
import { contextoPanel } from "@/lib/panel";
import { reintentarComentario } from "@/lib/tareas/reintentar";

/** Botón "Reintentar" de un envío con error. */
export async function reintentarEnvio(formData: FormData): Promise<void> {
  await requerirAdmin();
  const { actual } = await contextoPanel();
  const commentId = String(formData.get("comment_id") ?? "").trim();
  const volver = String(formData.get("volver") ?? "/panel/envios");
  if (!actual || !commentId) redirect(volver);
  const resultado = await reintentarComentario(obtenerContexto(), actual.id, commentId);
  const destino = new URL(volver, "http://x");
  destino.searchParams.set("reintento", resultado);
  redirect(`${destino.pathname}${destino.search}`);
}
