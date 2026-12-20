import { ErrorApiInstagram, type Boton, type ClienteInstagram, type Media, type PerfilUsuario } from "./tipos";

/**
 * Cuerpo `message` de la Send API. Con botón se usa la plantilla de botón (button template) con un
 * botón postback; sin botón, texto simple.
 */
export function cuerpoMensaje(texto: string, boton?: Boton): Record<string, unknown> {
  if (!boton) return { text: texto };
  return {
    attachment: {
      type: "template",
      payload: { template_type: "button", text: texto, buttons: [{ type: "postback", title: boton.titulo, payload: boton.payload }] },
    },
  };
}

export interface OpcionesCliente {
  /** p. ej. "https://graph.facebook.com" (variable IG_API_BASE_URL) */
  apiBaseUrl: string;
  /** p. ej. "v24.0" (variable IG_API_VERSION) */
  apiVersion: string;
  /** Devuelve el access token de la cuenta (descifrado de cuentas.token_cifrado). */
  obtenerToken: () => Promise<string>;
  /** Inyectable para tests. Por defecto, fetch global. */
  fetch?: typeof fetch;
  /** Timeout por petición en ms. */
  timeoutMs?: number;
}

/** Campos del perfil de usuario (API de perfil de usuario de mensajería de Instagram). */
export const CAMPOS_PERFIL = "name,username,profile_pic,is_user_follow_business";

/** Campos que pide la lista de reels del panel. */
export const CAMPOS_MEDIA = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp";

interface ErrorGraph {
  error?: { message?: string; code?: number; error_subcode?: number; fbtrace_id?: string };
}

/**
 * Único módulo que habla con la API de Instagram (Graph API, Instagram API with Unified Login).
 * Todo lo demás depende de la interfaz ClienteInstagram, así que se mockea fácil.
 */
export function crearClienteInstagram(opciones: OpcionesCliente): ClienteInstagram {
  const hacerFetch = opciones.fetch ?? fetch;
  const timeoutMs = opciones.timeoutMs ?? 10_000;
  const base = opciones.apiBaseUrl.replace(/\/+$/, "");
  const urlVersionada = (ruta: string) => `${base}/${opciones.apiVersion}/${ruta.replace(/^\/+/, "")}`;

  async function pedir<T>(url: string, init: RequestInit): Promise<T> {
    let respuesta: Response;
    try {
      respuesta = await hacerFetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      const motivo = error instanceof Error ? error.message : String(error);
      throw new ErrorApiInstagram(`Error de red con la API de Instagram: ${motivo}`, 0);
    }

    const texto = await respuesta.text();
    let cuerpo: unknown = null;
    try {
      cuerpo = texto ? JSON.parse(texto) : null;
    } catch {
      cuerpo = null;
    }

    if (!respuesta.ok) {
      const e = (cuerpo as ErrorGraph | null)?.error;
      throw new ErrorApiInstagram(
        e?.message ?? `HTTP ${respuesta.status}: ${texto.slice(0, 200)}`,
        respuesta.status,
        e?.code,
        e?.error_subcode,
        e?.fbtrace_id,
      );
    }
    return cuerpo as T;
  }

  async function getJson<T>(ruta: string, params: Record<string, string>): Promise<T> {
    const url = new URL(urlVersionada(ruta));
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const token = await opciones.obtenerToken();
    return pedir<T>(url.toString(), { method: "GET", headers: { authorization: `Bearer ${token}` } });
  }

  async function postJson<T>(ruta: string, cuerpo: unknown): Promise<T> {
    const token = await opciones.obtenerToken();
    return pedir<T>(urlVersionada(ruta), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(cuerpo),
    });
  }

  return {
    async enviarPrivateReply({ igUserId, commentId, texto, boton }) {
      const r = await postJson<{ recipient_id?: string; message_id?: string }>(
        `${encodeURIComponent(igUserId)}/messages`,
        { recipient: { comment_id: commentId }, message: cuerpoMensaje(texto, boton) },
      );
      return { messageId: r?.message_id ?? null, recipientId: r?.recipient_id ?? null };
    },

    async enviarMensaje({ igUserId, recipientId, texto, boton }) {
      const r = await postJson<{ recipient_id?: string; message_id?: string }>(
        `${encodeURIComponent(igUserId)}/messages`,
        { recipient: { id: recipientId }, message: cuerpoMensaje(texto, boton) },
      );
      return { messageId: r?.message_id ?? null, recipientId: r?.recipient_id ?? null };
    },

    async responderComentario({ commentId, texto }) {
      const r = await postJson<{ id?: string }>(`${encodeURIComponent(commentId)}/replies`, { message: texto });
      return { id: r?.id ?? null };
    },

    async obtenerPerfil({ igsid }): Promise<PerfilUsuario> {
      const r = await getJson<Record<string, unknown>>(encodeURIComponent(igsid), { fields: CAMPOS_PERFIL });
      const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
      return {
        username: texto(r?.username),
        nombre: texto(r?.name),
        foto: texto(r?.profile_pic),
        sigueCuenta: typeof r?.is_user_follow_business === "boolean" ? r.is_user_follow_business : null,
      };
    },

    async listarMedia({ igUserId, limite = 50 }) {
      const r = await getJson<{ data?: Array<Record<string, string | undefined>> }>(`${encodeURIComponent(igUserId)}/media`, {
        fields: CAMPOS_MEDIA,
        limit: String(limite),
      });
      return (r?.data ?? []).map(
        (m): Media => ({
          id: String(m.id),
          caption: m.caption ?? null,
          media_type: m.media_type ?? null,
          media_url: m.media_url ?? null,
          thumbnail_url: m.thumbnail_url ?? null,
          miniatura: m.thumbnail_url ?? (m.media_type === "IMAGE" || m.media_type === "CAROUSEL_ALBUM" ? m.media_url ?? null : null),
          permalink: m.permalink ?? null,
          timestamp: m.timestamp ?? null,
        }),
      );
    },
  };
}

/** Etiqueta para el panel. Sin media_product_type no se distingue un reel de un video: ambos son VIDEO. */
export function tipoMedia(mediaType: string | null): string {
  if (mediaType === "VIDEO") return "Reel / video";
  if (mediaType === "CAROUSEL_ALBUM") return "Carrusel";
  if (mediaType === "IMAGE") return "Imagen";
  return "Publicación";
}

// --- Conectar cuentas (Facebook Login for Business) ------------------------------------------

/** Permisos que pide el login: los 3 de la app más los de páginas para listar la cuenta. */
export const PERMISOS_LOGIN = [
  "instagram_basic",
  "instagram_manage_messages",
  "instagram_manage_comments",
  "pages_show_list",
  "pages_read_engagement",
  "business_management",
];

export interface OpcionesOAuth {
  apiBaseUrl: string;
  apiVersion: string;
  appId: string;
  appSecret: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** Una cuenta de Instagram profesional vinculada a una página que administras. */
export interface CuentaConectable {
  pageId: string;
  pageNombre: string;
  /** Token de la página: si viene de un token de usuario de larga duración, no caduca. */
  pageToken: string;
  igUserId: string;
  username: string | null;
}

/** URL del diálogo de login de Facebook. Con configId (Facebook Login for Business) no se mandan scopes. */
export function urlLoginFacebook(p: { apiVersion: string; appId: string; redirectUri: string; state: string; configId?: string }): string {
  const url = new URL(`https://www.facebook.com/${p.apiVersion}/dialog/oauth`);
  url.searchParams.set("client_id", p.appId);
  url.searchParams.set("redirect_uri", p.redirectUri);
  url.searchParams.set("state", p.state);
  url.searchParams.set("response_type", "code");
  if (p.configId) url.searchParams.set("config_id", p.configId);
  else url.searchParams.set("scope", PERMISOS_LOGIN.join(","));
  return url.toString();
}

/**
 * Canje del login: code → token de usuario → token de larga duración → páginas con su cuenta de
 * Instagram (GET /me/accounts de la Graph API de Facebook). Los tokens nunca salen del servidor.
 */
export function crearClienteOAuth(o: OpcionesOAuth) {
  const hacerFetch = o.fetch ?? fetch;
  const base = `${o.apiBaseUrl.replace(/\/+$/, "")}/${o.apiVersion}`;

  async function get<T>(ruta: string, params: Record<string, string>): Promise<T> {
    const url = new URL(`${base}/${ruta}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await hacerFetch(url.toString(), { signal: AbortSignal.timeout(o.timeoutMs ?? 15_000) });
    } catch (error) {
      throw new ErrorApiInstagram(`Error de red con Meta: ${error instanceof Error ? error.message : String(error)}`, 0);
    }
    const cuerpo = (await res.json().catch(() => null)) as (T & ErrorGraph) | null;
    if (!res.ok || !cuerpo) {
      const e = cuerpo?.error;
      throw new ErrorApiInstagram(e?.message ?? `HTTP ${res.status}`, res.status, e?.code, e?.error_subcode, e?.fbtrace_id);
    }
    return cuerpo;
  }

  return {
    async canjearCodigo(code: string, redirectUri: string): Promise<string> {
      const corto = await get<{ access_token?: string }>("oauth/access_token", {
        client_id: o.appId,
        client_secret: o.appSecret,
        redirect_uri: redirectUri,
        code,
      });
      if (!corto.access_token) throw new ErrorApiInstagram("Meta no devolvió el token", 200);
      const largo = await get<{ access_token?: string }>("oauth/access_token", {
        grant_type: "fb_exchange_token",
        client_id: o.appId,
        client_secret: o.appSecret,
        fb_exchange_token: corto.access_token,
      });
      return largo.access_token ?? corto.access_token;
    },

    async cuentasDeInstagram(tokenUsuario: string): Promise<CuentaConectable[]> {
      const r = await get<{
        data?: Array<{ id?: string; name?: string; access_token?: string; instagram_business_account?: { id?: string; username?: string } }>;
      }>("me/accounts", {
        fields: "id,name,access_token,instagram_business_account{id,username}",
        limit: "100",
        access_token: tokenUsuario,
      });
      return (r.data ?? [])
        .filter((p) => p.id && p.access_token && p.instagram_business_account?.id)
        .map((p) => ({
          pageId: String(p.id),
          pageNombre: p.name ?? "",
          pageToken: p.access_token!,
          igUserId: String(p.instagram_business_account!.id),
          username: p.instagram_business_account!.username ?? null,
        }));
    },
  };
}
