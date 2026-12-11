/**
 * Da de alta (o actualiza) una cuenta de Instagram con su token cifrado.
 *
 *   IG_ACCESS_TOKEN=... npm run cuenta:alta -- --ig-user-id 1784... [--nombre "Mi cuenta"] [--n8n-url https://...] [--inactiva]
 *
 * Lee SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ENCRYPTION_KEY, IG_API_VERSION e IG_API_BASE_URL
 * de .env.local.
 * - El token es el del usuario del sistema (SUAT): no caduca, se guarda con token_expira = null.
 * - Antes de guardar valida el token con GET /{ig_user_id}?fields=id,username y muestra el
 *   username. Si falla, explica el error y no guarda nada.
 * - Si no pasas --nombre, usa el username.
 * - Si no pasas IG_ACCESS_TOKEN y existe la cuenta "MIGRAR" (creada por la migración que eliminó
 *   config_token), usa el token que se movió ahí.
 * - Si existe la cuenta "MIGRAR" y la tuya aún no, la reclama (conserva reglas y log migrados).
 */
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { leerClave } from "../lib/cifrado.ts";
import { altaCuenta, type DbAlta, type FilaCuenta } from "../lib/alta-cuenta.ts";

function env(nombre: string): string {
  const v = process.env[nombre]?.trim();
  if (!v) {
    console.error(`Falta ${nombre} (ponla en .env.local o en el entorno)`);
    process.exit(1);
  }
  return v;
}

function fallar(paso: string, mensaje: string): never {
  console.error(`${paso}: ${mensaje}`);
  process.exit(1);
}

const { values: args } = parseArgs({
  options: {
    nombre: { type: "string" },
    "ig-user-id": { type: "string" },
    "n8n-url": { type: "string" },
    inactiva: { type: "boolean", default: false },
  },
});

const clave = leerClave(env("ENCRYPTION_KEY"));
const supabase = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const db: DbAlta = {
  async leerMigrar() {
    const { data, error } = await supabase.from("cuentas").select("id, token_cifrado").eq("ig_user_id", "MIGRAR").maybeSingle();
    if (error) fallar("No se pudo leer la tabla cuentas (¿aplicaste las migraciones?)", error.message);
    return data;
  },
  async buscarPorIgId(igUserId) {
    const { data, error } = await supabase.from("cuentas").select("id").eq("ig_user_id", igUserId).maybeSingle();
    if (error) fallar("No se pudo leer la tabla cuentas", error.message);
    return data;
  },
  async actualizar(id: number, fila: FilaCuenta) {
    const { error } = await supabase.from("cuentas").update(fila).eq("id", id);
    if (error) fallar("Error guardando la cuenta", error.message);
  },
  async insertar(fila: FilaCuenta) {
    const { error } = await supabase.from("cuentas").insert(fila);
    if (error) fallar("Error guardando la cuenta", error.message);
  },
};

const r = await altaCuenta(
  {
    igUserId: args["ig-user-id"],
    nombre: args.nombre,
    n8nUrl: args["n8n-url"],
    inactiva: args.inactiva,
    token: process.env.IG_ACCESS_TOKEN,
    apiBaseUrl: process.env.IG_API_BASE_URL?.trim() || "https://graph.facebook.com",
    apiVersion: env("IG_API_VERSION"),
  },
  { db, clave, log: (m) => console.log(m) },
);

if (!r.ok) fallar("No se registró la cuenta", r.error);
console.log(
  `Cuenta ${r.nombre} (@${r.username ?? "?"}, ${r.igUserId}) ${r.accion}. Token cifrado guardado, sin fecha de caducidad.`,
);
