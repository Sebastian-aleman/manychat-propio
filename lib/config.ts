/**
 * Lectura de variables de entorno. Se leen en cada llamada (no al importar)
 * para que los tests puedan cambiarlas con vi.stubEnv.
 */
import { leerClave } from "@/lib/cifrado";

export function opcional(nombre: string): string | undefined {
  const valor = process.env[nombre];
  return valor && valor.trim() !== "" ? valor.trim() : undefined;
}

export function requerida(nombre: string): string {
  const valor = opcional(nombre);
  if (!valor) throw new Error(`Falta la variable de entorno ${nombre}`);
  return valor;
}

export interface ConfigInstagram {
  /** Versión de la Graph API, p. ej. la vigente en la documentación de Meta. */
  apiVersion: string;
  /** Host base de la API (Unified Login: https://graph.facebook.com). */
  apiBaseUrl: string;
}

export function configInstagram(): ConfigInstagram {
  return {
    apiVersion: requerida("IG_API_VERSION"),
    apiBaseUrl: opcional("IG_API_BASE_URL") ?? "https://graph.facebook.com",
  };
}

/** Secreto de la app de Meta (Configuración de la app > Básica). Valida X-Hub-Signature-256. */
export function appSecret(): string | undefined {
  return opcional("IG_APP_SECRET");
}

/** Token de verificación que se configura en el panel de webhooks de Meta. */
export function verifyToken(): string | undefined {
  return opcional("IG_VERIFY_TOKEN");
}

/** Clave AES-256-GCM para cifrar los tokens de las cuentas. */
export function claveCifrado(): Buffer {
  return leerClave(opcional("ENCRYPTION_KEY"));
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

/** Webhook (p. ej. de n8n) que recibe las alertas. Opcional. */
export function alertaWebhookUrl(): string | undefined {
  return opcional("ALERTA_WEBHOOK_URL");
}

/** Telegram directo para alertas (opcional): token del bot (@BotFather) y chat. */
export function alertaTelegram(): { token: string; chatId: string } | undefined {
  const token = opcional("TELEGRAM_BOT_TOKEN");
  const chatId = opcional("TELEGRAM_CHAT_ID");
  return token && chatId ? { token, chatId } : undefined;
}

/** Alertas por correo con Resend (opcional). */
export function alertaEmail(): { apiKey: string; para: string; de: string } | undefined {
  const apiKey = opcional("RESEND_API_KEY");
  const para = opcional("ALERTA_EMAIL_PARA");
  if (!apiKey || !para) return undefined;
  return { apiKey, para, de: opcional("ALERTA_EMAIL_DE") ?? "ManyChat propio <onboarding@resend.dev>" };
}

/** Envíos máximos por cuenta en cada corrida de la cola de reintentos. Default 30. */
export function maxReintentosPorCorrida(): number {
  const n = Number(opcional("REINTENTOS_POR_CORRIDA"));
  return Number.isInteger(n) && n > 0 ? n : 30;
}

/** Horas que se pausa el bot en una conversación cuando contestas a mano. Default 12. */
export function pausaBotHoras(): number {
  const n = Number(opcional("PAUSA_BOT_HORAS"));
  return Number.isFinite(n) && n > 0 ? n : 12;
}

/** Supabase Auth del panel (clave pública anon/publishable). */
export function configAuth(): { url: string; anonKey: string } {
  return { url: requerida("SUPABASE_URL"), anonKey: requerida("SUPABASE_ANON_KEY") };
}

/** Único correo con acceso al panel. */
export function adminEmail(): string | undefined {
  return opcional("ADMIN_EMAIL")?.toLowerCase();
}

/** URL pública de la app (para el enlace del magic link). */
export function appUrl(): string | undefined {
  return opcional("APP_URL")?.replace(/\/+$/, "");
}

/**
 * Base de los links de descarga de archivos que van en los DMs: APP_URL o, si falta, el dominio de
 * producción que Vercel pone en VERCEL_PROJECT_PRODUCTION_URL. null si no hay ninguno.
 */
export function urlBasePublica(): string | null {
  const vercel = opcional("VERCEL_PROJECT_PRODUCTION_URL");
  return appUrl() ?? (vercel ? `https://${vercel.replace(/^https?:\/\//, "").replace(/\/+$/, "")}` : null);
}

/**
 * Conectar cuentas desde el panel (Facebook Login for Business). Requiere META_APP_ID, IG_APP_SECRET
 * y APP_URL (la redirección es APP_URL/api/meta/callback). META_LOGIN_CONFIG_ID es opcional.
 */
export function configLoginMeta(): { appId: string; appSecret: string; redirectUri: string; configId?: string } | null {
  const appId = opcional("META_APP_ID");
  const appSecret = appSecret_();
  const base = appUrl();
  if (!appId || !appSecret || !base) return null;
  return { appId, appSecret, redirectUri: `${base}/api/meta/callback`, configId: opcional("META_LOGIN_CONFIG_ID") };
}

function appSecret_(): string | undefined {
  return opcional("IG_APP_SECRET");
}
