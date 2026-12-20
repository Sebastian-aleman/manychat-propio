import type { CambiosCuenta } from "@/lib/db/panel";

/** Valida el formulario de una cuenta. Devuelve los cambios o un mensaje de error. */
export function leerCuenta(formData: FormData): CambiosCuenta | string {
  const nombre = String(formData.get("nombre") ?? "").trim();
  const n8n = String(formData.get("n8n_webhook_url") ?? "").trim();
  const pausa = String(formData.get("pausa_bot_horas") ?? "").trim();
  if (!nombre) return "Falta el nombre";
  if (nombre.length > 80) return "El nombre puede tener hasta 80 caracteres";
  if (n8n && !/^https:\/\/\S+$/i.test(n8n)) return "La URL de n8n debe empezar con https://";
  let horas: number | null = null;
  if (pausa) {
    horas = Number(pausa);
    if (!Number.isInteger(horas) || horas < 1 || horas > 720) return "La pausa debe ser un número entero de horas entre 1 y 720";
  }
  return { nombre, n8n_webhook_url: n8n || null, pausa_bot_horas: horas, activa: formData.get("activa") === "on" };
}
