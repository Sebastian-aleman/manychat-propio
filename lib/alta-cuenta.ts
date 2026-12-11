/**
 * Lógica de `npm run cuenta:alta` (el script solo conecta Supabase y la consola).
 * Este módulo lo ejecuta Node directamente (type stripping), por eso solo usa imports
 * relativos con extensión .ts y nada de alias "@/".
 */
import { cifrar } from "./cifrado.ts";

export interface FilaMigrar {
  id: number;
  token_cifrado: string | null;
}

/** Acceso mínimo a la tabla cuentas que necesita el alta. */
export interface DbAlta {
  /** Cuenta temporal "MIGRAR" creada por la migración de config_token, si existe. */
  leerMigrar(): Promise<FilaMigrar | null>;
  buscarPorIgId(igUserId: string): Promise<{ id: number } | null>;
  actualizar(id: number, fila: FilaCuenta): Promise<void>;
  insertar(fila: FilaCuenta): Promise<void>;
}

export interface FilaCuenta {
  ig_user_id: string;
  nombre: string;
  token_cifrado: string;
  /** null = token sin caducidad (SUAT). */
  token_expira: null;
  token_actualizado_en: string;
  activa: boolean;
  n8n_webhook_url?: string;
}

export interface OpcionesAlta {
  igUserId?: string;
  nombre?: string;
  n8nUrl?: string;
  inactiva?: boolean;
  /** IG_ACCESS_TOKEN. Si falta, se usa el token "plano:" de la cuenta MIGRAR. */
  token?: string;
  apiBaseUrl: string;
  apiVersion: string;
}

export interface DependenciasAlta {
  db: DbAlta;
  clave: Buffer;
  fetch?: typeof fetch;
  ahora?: () => Date;
  log?: (mensaje: string) => void;
}

export type ResultadoAlta =
  | { ok: true; accion: "creada" | "actualizada"; igUserId: string; username: string | null; nombre: string }
  | { ok: false; error: string };

export type ResultadoValidacion = { ok: true; id: string; username: string | null } | { ok: false; error: string };

interface ErrorGraph {
  message?: string;
  code?: number;
  error_subcode?: number;
}

/** Explica un error de la Graph API al validar el token. Siempre incluye el mensaje de Meta. */
export function explicarErrorValidacion(status: number, error: ErrorGraph | undefined): string {
  const meta = error?.message ? `Meta dice: "${error.message}"` : `HTTP ${status}`;
  const codigo = error?.code !== undefined ? ` (código ${error.code}${error.error_subcode ? `/${error.error_subcode}` : ""})` : "";
  let pista = "Revisa el token, el --ig-user-id y que IG_API_VERSION sea una versión vigente.";
  if (error?.code === 190) {
    pista = "El token no es válido (mal copiado, revocado o de otra app). Genera otro token del usuario del sistema.";
  } else if (error?.code === 100) {
    pista =
      "El ID no existe o ese token no tiene acceso a esa cuenta. Revisa el --ig-user-id y que la cuenta de " +
      "Instagram esté asignada al usuario del sistema con los permisos instagram_basic, " +
      "instagram_manage_messages e instagram_manage_comments.";
  } else if (error?.code === 10 || error?.code === 200) {
    pista = "Al token le faltan permisos: instagram_basic, instagram_manage_messages e instagram_manage_comments.";
  }
  return `${meta}${codigo}. ${pista}`;
}

/** Valida el token con GET /{ig_user_id}?fields=id,username. */
export async function validarToken(params: {
  apiBaseUrl: string;
  apiVersion: string;
  igUserId: string;
  token: string;
  fetch?: typeof fetch;
}): Promise<ResultadoValidacion> {
  const hacerFetch = params.fetch ?? fetch;
  const base = params.apiBaseUrl.replace(/\/+$/, "");
  const url = new URL(`${base}/${params.apiVersion}/${encodeURIComponent(params.igUserId)}`);
  url.searchParams.set("fields", "id,username");

  let res: Response;
  try {
    res = await hacerFetch(url.toString(), {
      headers: { authorization: `Bearer ${params.token}` },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    return { ok: false, error: `No se pudo conectar con ${base}: ${e instanceof Error ? e.message : String(e)}` };
  }

  const cuerpo = (await res.json().catch(() => null)) as { id?: string; username?: string; error?: ErrorGraph } | null;
  if (!res.ok) return { ok: false, error: explicarErrorValidacion(res.status, cuerpo?.error) };
  if (!cuerpo?.id) return { ok: false, error: `Respuesta inesperada de Meta (sin "id"): HTTP ${res.status}.` };
  if (String(cuerpo.id) !== params.igUserId) {
    return {
      ok: false,
      error: `Meta devolvió el ID ${cuerpo.id}, distinto del --ig-user-id ${params.igUserId}. Usa el ID de la cuenta de Instagram (el que llega como entry.id en el webhook).`,
    };
  }
  return { ok: true, id: String(cuerpo.id), username: cuerpo.username ?? null };
}

/**
 * Registra o actualiza una cuenta. Primero valida el token contra Meta; si algo falla,
 * devuelve el error y NO escribe nada en la base.
 */
export async function altaCuenta(op: OpcionesAlta, deps: DependenciasAlta): Promise<ResultadoAlta> {
  const log = deps.log ?? (() => {});
  const ahora = deps.ahora ?? (() => new Date());

  const igUserId = op.igUserId?.trim();
  if (!igUserId) {
    return { ok: false, error: "Falta --ig-user-id (el ID de la cuenta de Instagram, p. ej. 17841442791281353)." };
  }
  if (!/^\d+$/.test(igUserId)) return { ok: false, error: `--ig-user-id debe ser numérico: "${igUserId}".` };

  const migrar = await deps.db.leerMigrar();
  let token = op.token?.trim();
  if (!token && migrar?.token_cifrado?.startsWith("plano:")) {
    token = migrar.token_cifrado.slice("plano:".length);
    log("Usando el token movido desde config_token.");
  }
  if (!token) return { ok: false, error: "Falta IG_ACCESS_TOKEN (el token del usuario del sistema)." };

  const v = await validarToken({ apiBaseUrl: op.apiBaseUrl, apiVersion: op.apiVersion, igUserId, token, fetch: deps.fetch });
  if (!v.ok) return { ok: false, error: `El token no pasó la validación. No se guardó nada.\n${v.error}` };
  log(`Token válido para @${v.username ?? "(sin username)"} (${v.id}).`);

  const nombre = op.nombre?.trim() || v.username || igUserId;
  const fila: FilaCuenta = {
    ig_user_id: igUserId,
    nombre,
    token_cifrado: cifrar(token, deps.clave),
    token_expira: null,
    token_actualizado_en: ahora().toISOString(),
    activa: !op.inactiva,
    ...(op.n8nUrl ? { n8n_webhook_url: op.n8nUrl } : {}),
  };

  const existente = await deps.db.buscarPorIgId(igUserId);
  const destino = existente ?? migrar;
  if (destino) await deps.db.actualizar(destino.id, fila);
  else await deps.db.insertar(fila);

  return { ok: true, accion: destino ? "actualizada" : "creada", igUserId, username: v.username, nombre };
}
