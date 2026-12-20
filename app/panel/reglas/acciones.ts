"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { almacenSupabase, borrarSinFallar, cambiosDeArchivo } from "@/lib/archivos";
import { actualizarRegla, borrarRegla, crearRegla, listarReglas, obtenerRegla } from "@/lib/db/panel";
import { leerRegla } from "@/lib/formulario-regla";
import { codigoDesde, codigoLibre, codigoOcupado } from "@/lib/links";
import { revisarChoques, revisarContenido, soloAvisos, soloErrores } from "@/lib/validar-regla";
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

  // Mismas validaciones que muestra el editor en vivo; aquí son las que mandan.
  const archivo = formData.get("archivo");
  const archivoNuevo = archivo instanceof File && archivo.size > 0;
  const quitar = formData.get("quitar_archivo") === "on";
  const tieneArchivo = archivoNuevo || (Boolean(anterior?.archivo_token) && !quitar);
  const problemas = [
    ...revisarContenido({ ...datos, tieneArchivo }),
    ...revisarChoques({ id, ...datos }, await listarReglas(db, actual.id)),
  ];
  const errores = soloErrores(problemas);
  if (errores.length) redirect(`${volver}?error=${encodeURIComponent(errores.map((e) => e.texto).join("\n"))}`);

  // Código del link rastreable (/r/<codigo>): el que escribiste, el que ya tenía o uno a partir de la palabra.
  if (datos.codigo && datos.codigo !== anterior?.codigo && (await codigoOcupado(db, datos.codigo, id))) {
    redirect(`${volver}?error=${encodeURIComponent(`El código "${datos.codigo}" ya lo usa otra regla.`)}`);
  }
  datos.codigo = datos.codigo ?? anterior?.codigo ?? (await codigoLibre(db, codigoDesde(datos.palabra_clave), id));

  // Archivo: se sube antes de guardar; el anterior se borra solo si la regla se guardó bien.
  const almacen = almacenSupabase(db);
  const cambios = await cambiosDeArchivo({
    cuentaId: actual.id,
    anterior,
    archivo: archivo instanceof File ? archivo : null,
    quitar,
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
  const avisos = soloAvisos(problemas).map((a) => a.texto);
  redirect(`/panel/reglas?ok=guardada${avisos.length ? `&aviso=${encodeURIComponent(avisos.join("\n"))}` : ""}`);
}

export async function alternarRegla(formData: FormData): Promise<void> {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  const id = Number(formData.get("id"));
  const activa = formData.get("activa") === "1";
  if (actual && id) {
    if (activa) {
      // Encender una regla no puede dejar dos activas con la misma palabra en el mismo reel.
      const reglas = await listarReglas(db, actual.id);
      const regla = reglas.find((r) => r.id === id);
      const errores = regla ? soloErrores(revisarChoques({ ...regla, activa: true }, reglas)) : [];
      if (errores.length) redirect(`/panel/reglas?error=${encodeURIComponent(errores.map((e) => e.texto).join("\n"))}`);
    }
    await actualizarRegla(db, actual.id, id, { activa });
  }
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
