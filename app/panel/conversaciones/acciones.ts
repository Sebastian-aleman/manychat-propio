"use server";

import { redirect } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { refrescarPerfil } from "@/lib/chatbot/procesar-mensaje";
import { responderDesdePanel } from "@/lib/chatbot/responder-manual";
import { cambiarBot } from "@/lib/db/panel";
import { obtenerContexto } from "@/lib/dependencias";
import { contextoPanel } from "@/lib/panel";

function volverA(formData: FormData): string {
  const volver = String(formData.get("volver") ?? "/panel/conversaciones");
  return volver.startsWith("/panel/") ? volver : "/panel/conversaciones";
}

export async function cambiarEstadoBot(formData: FormData): Promise<void> {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  const id = Number(formData.get("id"));
  if (actual && id) await cambiarBot(db, actual.id, id, formData.get("activo") === "1");
  redirect(volverA(formData));
}

/** Contexto real con la cuenta seleccionada (con su token, que nunca sale del servidor). */
async function cuentaActual() {
  const { actual } = await contextoPanel();
  if (!actual) return null;
  const ctx = obtenerContexto();
  const cuenta = await ctx.repo.obtenerCuentaPorId(actual.id);
  return cuenta ? { ctx, cuenta } : null;
}

/** Responder a mano desde el panel (pausa el bot de esa conversación). */
export async function responderConversacion(formData: FormData): Promise<void> {
  await requerirAdmin();
  const id = Number(formData.get("id"));
  const ruta = `/panel/conversaciones/${id}`;
  const datos = await cuentaActual();
  if (!datos || !Number.isInteger(id)) redirect("/panel/conversaciones");
  const { ctx, cuenta } = datos;
  const r = await responderDesdePanel(
    { repo: ctx.repo, cliente: ctx.crearCliente(cuenta), cuenta, pausaBotHoras: ctx.pausaBotHoras, ahora: ctx.ahora },
    id,
    String(formData.get("texto") ?? ""),
  );
  redirect(r.ok ? `${ruta}?ok=enviado` : `${ruta}?error=${encodeURIComponent(r.error)}`);
}

/** Vuelve a pedir @usuario y foto a Meta. */
export async function actualizarPerfil(formData: FormData): Promise<void> {
  await requerirAdmin();
  const id = Number(formData.get("id"));
  const datos = await cuentaActual();
  if (datos && Number.isInteger(id)) {
    const conv = await datos.ctx.repo.obtenerConversacion(id);
    if (conv && conv.cuenta_id === datos.cuenta.id) {
      await refrescarPerfil({ repo: datos.ctx.repo, cliente: datos.ctx.crearCliente(datos.cuenta), ahora: datos.ctx.ahora }, conv, true);
    }
  }
  redirect(volverA(formData));
}
