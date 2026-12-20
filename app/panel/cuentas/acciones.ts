"use server";

import { redirect } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { actualizarCuenta } from "@/lib/db/panel";
import { leerCuenta } from "@/lib/formulario-cuenta";
import { contextoPanel } from "@/lib/panel";

/** Nombre, URL de n8n, pausa del bot y activa/inactiva. El token no se toca aquí. */
export async function guardarCuenta(formData: FormData): Promise<void> {
  await requerirAdmin();
  const { db, cuentas } = await contextoPanel();
  const id = Number(formData.get("id"));
  if (!cuentas.some((c) => c.id === id)) redirect("/panel/cuentas");
  const cambios = leerCuenta(formData);
  if (typeof cambios === "string") redirect(`/panel/cuentas?error=${encodeURIComponent(cambios)}#cuenta-${id}`);
  await actualizarCuenta(db, id, cambios);
  redirect(`/panel/cuentas?ok=${encodeURIComponent("Cuenta guardada.")}`);
}
