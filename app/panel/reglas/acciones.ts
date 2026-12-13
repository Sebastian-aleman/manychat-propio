"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { almacenSupabase, borrarSinFallar, cambiosDeArchivo } from "@/lib/archivos";
import { actualizarRegla, borrarRegla, crearRegla, obtenerRegla } from "@/lib/db/panel";
import { leerRegla } from "@/lib/formulario-regla";
import { contextoPanel, tagMedia } from "@/lib/panel";

export async function guardarRegla(formData: FormData): Promise<void> {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  if (!actual) redirect("/panel");
  const id = Number(formData.get("id")) || null;
  const datos = leerRegla(formData);
  const volver = id ? `/panel/reglas/${id}` : "/panel/reglas/nueva";
  if (typeof datos === "string") redirect(`${volver}?error=${encodeURIComponent(datos)}`);

  const anterior = id ? await obtenerRegla(db, actual.id, id) : null;
  if (id && !anterior) redirect("/panel/reglas");

  // Archivo: se sube antes de guardar; el anterior se borra solo si la regla se guardó bien.
  const archivo = formData.get("archivo");
  const almacen = almacenSupabase(db);
  const cambios = await cambiosDeArchivo({
    cuentaId: actual.id,
    anterior,
    archivo: archivo instanceof File ? archivo : null,
    quitar: formData.get("quitar_archivo") === "on",
    almacen,
  });
  if (typeof cambios === "string") redirect(`${volver}?error=${encodeURIComponent(cambios)}`);

  try {
    if (id) await actualizarRegla(db, actual.id, id, { ...datos, ...cambios.datos });
    else await crearRegla(db, actual.id, { ...datos, ...cambios.datos });
  } catch (error) {
    await cambios.deshacer();
    throw error;
  }
  await borrarSinFallar(almacen, cambios.borrarDespues);
  redirect("/panel/reglas?ok=guardada");
}

export async function alternarRegla(formData: FormData): Promise<void> {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  const id = Number(formData.get("id"));
  if (actual && id) await actualizarRegla(db, actual.id, id, { activa: formData.get("activa") === "1" });
  redirect("/panel/reglas");
}

/** Borra la regla de la cuenta actual y su archivo. El log de envíos se conserva. */
export async function eliminarRegla(formData: FormData): Promise<void> {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  const id = Number(formData.get("id"));
  if (actual && Number.isInteger(id) && id > 0) {
    const regla = await obtenerRegla(db, actual.id, id);
    await borrarRegla(db, actual.id, id);
    await borrarSinFallar(almacenSupabase(db), regla?.archivo_ruta);
  }
  redirect("/panel/reglas?ok=eliminada");
}

/** Vuelve a pedir la lista de reels a Meta (p. ej. después de publicar uno nuevo). */
export async function actualizarReels(): Promise<void> {
  await requerirAdmin();
  const { actual } = await contextoPanel();
  if (actual) updateTag(tagMedia(actual.id));
  redirect("/panel/reglas");
}
