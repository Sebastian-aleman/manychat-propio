/**
 * Da de alta (o actualiza) una cuenta de Instagram con su token cifrado.
 *
 *   IG_ACCESS_TOKEN=... npm run cuenta:alta -- --nombre "Mi cuenta" [--ig-user-id 1784...] [--n8n-url https://...]
 *
 * Lee SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ENCRYPTION_KEY e IG_API_VERSION de .env.local.
 * - Si no pasas --ig-user-id, lo obtiene con GET /me?fields=user_id,username.
 * - Si no pasas IG_ACCESS_TOKEN y existe la cuenta "MIGRAR" (creada por la migración que eliminó
 *   config_token), usa el token que se movió ahí y lo cifra.
 * - Si existe la cuenta "MIGRAR" y la tuya aún no, la reclama (conserva reglas y log migrados).
 * - token_expira se estima en 60 días (el panel de Meta no informa la fecha exacta).
 */
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { cifrar, leerClave } from "../lib/cifrado.ts";

function env(nombre: string): string {
  const v = process.env[nombre]?.trim();
  if (!v) {
    console.error(`Falta ${nombre} (ponla en .env.local o en el entorno)`);
    process.exit(1);
  }
  return v;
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
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: migrar, error: errorLectura } = await db
  .from("cuentas")
  .select("id, token_cifrado")
  .eq("ig_user_id", "MIGRAR")
  .maybeSingle();
if (errorLectura) {
  console.error("No se pudo leer la tabla cuentas (¿aplicaste las migraciones?):", errorLectura.message);
  process.exit(1);
}

let token = process.env.IG_ACCESS_TOKEN?.trim();
if (!token && migrar?.token_cifrado?.startsWith("plano:")) {
  token = migrar.token_cifrado.slice("plano:".length);
  console.log("Usando el token movido desde config_token.");
}
if (!token) {
  console.error("Falta IG_ACCESS_TOKEN (el token long-lived de la cuenta).");
  process.exit(1);
}

let igUserId = args["ig-user-id"];
let nombre = args.nombre;
if (!igUserId || !nombre) {
  const base = process.env.IG_API_BASE_URL?.trim() || "https://graph.instagram.com";
  const url = `${base}/${env("IG_API_VERSION")}/me?fields=user_id,username`;
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } }).catch((e: Error) => {
    console.error("No se pudo conectar con la API de Instagram:", e.message);
    process.exit(1);
  });
  const cuerpo = (await res.json().catch(() => ({}))) as { user_id?: string; username?: string; error?: { message?: string } };
  if (!res.ok || !cuerpo.user_id) {
    console.error("No se pudo leer /me con ese token:", cuerpo.error?.message ?? res.status);
    process.exit(1);
  }
  igUserId ??= String(cuerpo.user_id);
  nombre ??= cuerpo.username ?? igUserId;
}

const fila = {
  ig_user_id: igUserId,
  nombre,
  token_cifrado: cifrar(token, clave),
  token_expira: new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString(),
  token_actualizado_en: new Date().toISOString(),
  activa: !args.inactiva,
  ...(args["n8n-url"] ? { n8n_webhook_url: args["n8n-url"] } : {}),
};

const { data: existente } = await db.from("cuentas").select("id").eq("ig_user_id", igUserId).maybeSingle();
const destino = existente ?? migrar;
const { error } = destino
  ? await db.from("cuentas").update(fila).eq("id", destino.id)
  : await db.from("cuentas").insert(fila);

if (error) {
  console.error("Error guardando la cuenta:", error.message);
  process.exit(1);
}
console.log(`Cuenta ${nombre} (${igUserId}) ${destino ? "actualizada" : "creada"}. Token cifrado guardado.`);
