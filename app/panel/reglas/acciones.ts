"use server";

import { redirect } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { actualizarRegla, crearRegla } from "@/lib/db/panel";
import { leerRegla } from "@/lib/formulario-regla";
import { contextoPanel } from "@/lib/panel";

export async function guardarRegla(formData: FormData): Promise<void> {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  if (!actual) redirect("/panel");
  const id = Number(formData.get("id")) || null;
  const datos = leerRegla(formData);
  const volver = id ? `/panel/reglas/${id}` : "/panel/reglas/nueva";
  if (typeof datos === "string") redirect(`${volver}?error=${encodeURIComponent(datos)}`);

  if (id) await actualizarRegla(db, actual.id, id, datos);
  else await crearRegla(db, actual.id, datos);
  redirect("/panel/reglas?ok=1");
}

export async function alternarRegla(formData: FormData): Promise<void> {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  const id = Number(formData.get("id"));
  if (actual && id) await actualizarRegla(db, actual.id, id, { activa: formData.get("activa") === "1" });
  redirect("/panel/reglas");
}
