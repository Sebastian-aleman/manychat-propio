/**
 * Lectura de variables de entorno. Se leen en cada llamada (no al importar)
 * para que los tests puedan cambiarlas con vi.stubEnv.
 */

function opcional(nombre: string): string | undefined {
  const valor = process.env[nombre];
  return valor && valor.trim() !== "" ? valor.trim() : undefined;
}

function requerida(nombre: string): string {
  const valor = opcional(nombre);
  if (!valor) throw new Error(`Falta la variable de entorno ${nombre}`);
  return valor;
}

export interface ConfigInstagram {
  /** ID de la cuenta profesional de Instagram (la propia). */
  igUserId: string;
  /** Versión de la Graph API, p. ej. "v24.0". */
  apiVersion: string;
  /** Host base de la API. */
  apiBaseUrl: string;
  /** Token de respaldo si no hay uno en config_token. */
  accessToken?: string;
}

export function configInstagram(): ConfigInstagram {
  return {
    igUserId: requerida("IG_USER_ID"),
    apiVersion: requerida("IG_API_VERSION"),
    apiBaseUrl: opcional("IG_API_BASE_URL") ?? "https://graph.instagram.com",
    accessToken: opcional("IG_ACCESS_TOKEN"),
  };
}

/** Secreto de la app de Meta (firma X-Hub-Signature-256). */
export function appSecret(): string | undefined {
  return opcional("IG_APP_SECRET");
}

/** Token de verificación que se configura en el panel de webhooks de Meta. */
export function verifyToken(): string | undefined {
  return opcional("IG_VERIFY_TOKEN");
}

export function configSupabase(): { url: string; serviceRoleKey: string } {
  return {
    url: requerida("SUPABASE_URL"),
    serviceRoleKey: requerida("SUPABASE_SERVICE_ROLE_KEY"),
  };
}

export function cronSecret(): string | undefined {
  return opcional("CRON_SECRET");
}
