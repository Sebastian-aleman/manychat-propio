/**
 * Archivos adjuntos de las reglas (PDF, Excel, Word…).
 * Se guardan en el bucket privado "archivos-reglas" de Supabase Storage. El DM no lleva el archivo
 * sino un link de la app (/archivo/<token>) que redirige a una URL firmada de 60 s: así el bucket
 * sigue privado, el link es corto y deja de funcionar si se quita el archivo o se borra la regla.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const BUCKET_ARCHIVOS = "archivos-reglas";
/** Vercel corta los formularios en 4.5 MB: el archivo no puede pasar de 4 MB. */
export const MAX_BYTES_ARCHIVO = 4 * 1024 * 1024;
/** Segundos de validez de la URL firmada a la que redirige /archivo/<token>. */
export const VIGENCIA_URL_FIRMADA_S = 60;

export const TIPOS_ARCHIVO: Record<string, string> = {
  pdf: "application/pdf",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  zip: "application/zip",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

/** Para el atributo accept del <input type="file">. */
export const ACEPTAR_ARCHIVOS = Object.keys(TIPOS_ARCHIVO)
  .map((e) => `.${e}`)
  .join(",");

export interface DatosArchivo {
  archivo_ruta: string | null;
  archivo_nombre: string | null;
  archivo_tipo: string | null;
  archivo_tamano: number | null;
  archivo_token: string | null;
}

export const SIN_ARCHIVO: DatosArchivo = {
  archivo_ruta: null,
  archivo_nombre: null,
  archivo_tipo: null,
  archivo_tamano: null,
  archivo_token: null,
};

/** Lo mínimo de un archivo subido (File del formulario o un objeto de prueba). */
export interface ArchivoSubido {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export function extension(nombre: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(nombre.trim());
  return m ? m[1].toLowerCase() : "";
}

/** Valida tipo y tamaño. Devuelve el tipo MIME o un mensaje de error para el formulario. */
export function validarArchivo(a: ArchivoSubido): { tipo: string } | string {
  const tipo = TIPOS_ARCHIVO[extension(a.name)];
  if (!tipo) return `Tipo de archivo no permitido (${a.name}). Usa PDF, Excel, CSV, Word, PowerPoint, TXT, ZIP o imagen.`;
  if (a.size <= 0) return "El archivo está vacío.";
  if (a.size > MAX_BYTES_ARCHIVO) {
    return `El archivo pesa ${(a.size / 1024 / 1024).toFixed(1)} MB; el máximo es 4 MB. Para archivos más grandes usa el campo Link (p. ej. Google Drive).`;
  }
  return { tipo };
}

/** Nombre apto para la ruta del bucket: sin carpetas, sin acentos ni caracteres raros. */
export function nombreSeguro(nombre: string): string {
  const base = nombre.split(/[\\/]/).pop() ?? "archivo";
  const ext = extension(base);
  const sinExt = ext ? base.slice(0, -(ext.length + 1)) : base;
  const limpio = sinExt
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${limpio || "archivo"}${ext ? `.${ext}` : ""}`;
}

/** Nombre para mostrar y para la descarga (sin carpetas, máx. 120 caracteres). */
export function nombreVisible(nombre: string): string {
  const base = (nombre.split(/[\\/]/).pop() ?? "").trim();
  return (base || "archivo").slice(0, 120);
}

export function formatoTamano(bytes: number | null | undefined): string {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const esTokenValido = (token: string) => UUID.test(token);

/** Link público de descarga que va en el DM. */
export function urlDescarga(urlBase: string, token: string): string {
  return `${urlBase.replace(/\/+$/, "")}/archivo/${token}`;
}

// --- Almacenamiento ---------------------------------------------------------------

/** Operaciones sobre el bucket. Real: Supabase Storage. Tests: en memoria. */
export interface AlmacenArchivos {
  subir(ruta: string, contenido: ArrayBuffer, tipo: string): Promise<void>;
  borrar(rutas: string[]): Promise<void>;
  urlFirmada(ruta: string, nombreDescarga: string): Promise<string>;
}

export function almacenSupabase(db: SupabaseClient): AlmacenArchivos {
  const bucket = () => db.storage.from(BUCKET_ARCHIVOS);
  return {
    async subir(ruta, contenido, tipo) {
      const { error } = await bucket().upload(ruta, contenido, { contentType: tipo, upsert: false });
      if (error) throw new Error(`No se pudo subir el archivo: ${error.message}`);
    },
    async borrar(rutas) {
      if (rutas.length === 0) return;
      const { error } = await bucket().remove(rutas);
      if (error) throw new Error(`No se pudo borrar el archivo: ${error.message}`);
    },
    async urlFirmada(ruta, nombreDescarga) {
      const { data, error } = await bucket().createSignedUrl(ruta, VIGENCIA_URL_FIRMADA_S, { download: nombreDescarga });
      if (error || !data) throw new Error(`No se pudo firmar la URL: ${error?.message ?? "sin datos"}`);
      return data.signedUrl;
    },
  };
}

/** Borra sin lanzar: un archivo huérfano en el bucket no debe romper la acción del panel. */
export async function borrarSinFallar(almacen: AlmacenArchivos, ruta: string | null | undefined): Promise<void> {
  if (!ruta) return;
  try {
    await almacen.borrar([ruta]);
  } catch (error) {
    console.error("[archivos] no se pudo borrar", ruta, error instanceof Error ? error.message : error);
  }
}

export interface CambiosArchivo {
  /** Columnas a guardar en la regla (vacío = no tocar el archivo). */
  datos: Partial<DatosArchivo>;
  /** Archivo viejo a borrar DESPUÉS de guardar la regla. */
  borrarDespues: string | null;
  /** Si guardar la regla falla, borra lo que se acaba de subir. */
  deshacer: () => Promise<void>;
}

/**
 * Decide qué hacer con el archivo de una regla al guardar el formulario:
 * subir uno nuevo (reemplaza al anterior), quitarlo, o no tocarlo.
 * Sube ANTES de guardar la regla; el archivo viejo se borra después (borrarDespues).
 */
export async function cambiosDeArchivo(p: {
  cuentaId: number;
  anterior: Pick<DatosArchivo, "archivo_ruta"> | null;
  archivo: ArchivoSubido | null;
  quitar: boolean;
  almacen: AlmacenArchivos;
  nuevoToken?: () => string;
}): Promise<CambiosArchivo | string> {
  const sinCambios: CambiosArchivo = { datos: {}, borrarDespues: null, deshacer: async () => {} };
  const anterior = p.anterior?.archivo_ruta ?? null;

  if (p.archivo && p.archivo.size > 0) {
    const v = validarArchivo(p.archivo);
    if (typeof v === "string") return v;
    const token = (p.nuevoToken ?? (() => crypto.randomUUID()))();
    const ruta = `${p.cuentaId}/${token}/${nombreSeguro(p.archivo.name)}`;
    try {
      await p.almacen.subir(ruta, await p.archivo.arrayBuffer(), v.tipo);
    } catch (error) {
      return error instanceof Error ? error.message : "No se pudo subir el archivo.";
    }
    return {
      datos: {
        archivo_ruta: ruta,
        archivo_nombre: nombreVisible(p.archivo.name),
        archivo_tipo: v.tipo,
        archivo_tamano: p.archivo.size,
        archivo_token: token,
      },
      borrarDespues: anterior,
      deshacer: () => borrarSinFallar(p.almacen, ruta),
    };
  }

  if (p.quitar && anterior) return { datos: { ...SIN_ARCHIVO }, borrarDespues: anterior, deshacer: async () => {} };
  return sinCambios;
}

/** Resuelve /archivo/<token>: URL firmada para redirigir, o null si no existe. */
export async function descargaPorToken(
  db: SupabaseClient,
  almacen: AlmacenArchivos,
  token: string,
): Promise<string | null> {
  if (!esTokenValido(token)) return null;
  const { data, error } = await db
    .from("reglas")
    .select("archivo_ruta, archivo_nombre")
    .eq("archivo_token", token)
    .maybeSingle();
  if (error) throw new Error(`descargaPorToken: ${error.message}`);
  const fila = data as { archivo_ruta: string | null; archivo_nombre: string | null } | null;
  if (!fila?.archivo_ruta) return null;
  return almacen.urlFirmada(fila.archivo_ruta, fila.archivo_nombre ?? "archivo");
}
