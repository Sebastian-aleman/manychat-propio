"use server";

import { redirect } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { cambiarBot } from "@/lib/db/panel";
import { contextoPanel } from "@/lib/panel";

export async function cambiarEstadoBot(formData: FormData): Promise<void> {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  const id = Number(formData.get("id"));
  if (actual && id) await cambiarBot(db, actual.id, id, formData.get("activo") === "1");
  const volver = String(formData.get("volver") ?? "/panel/conversaciones");
  redirect(volver.startsWith("/panel/") ? volver : "/panel/conversaciones");
}
