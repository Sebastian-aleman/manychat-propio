import type { Cuenta, Regla } from "@/lib/db/tipos";

export const MI_IG_ID = "17841400000000001";
export const REEL_ID = "18000000000000001";
export const APP_SECRET = "secreto-de-prueba";
export const VERIFY_TOKEN = "token-verificacion-prueba";

interface OpcionesComentario {
  commentId?: string;
  texto?: string;
  autorId?: string;
  username?: string;
  mediaId?: string;
  /** epoch en segundos */
  time?: number;
}

/** Un cambio "comments" como lo manda Meta. */
export function cambioComentario(o: OpcionesComentario = {}) {
  return {
    field: "comments",
    value: {
      from: { id: o.autorId ?? "990000000000001", username: o.username ?? "ana.lopez" },
      media: { id: o.mediaId ?? REEL_ID, media_product_type: "REELS" },
      id: o.commentId ?? "17860000000000001",
      text: o.texto ?? "Quiero la GUÍA 🔥",
    },
  };
}

/** Payload de webhook completo con uno o varios cambios. */
export function payloadComentarios(cambios = [cambioComentario()], time = Math.floor(Date.now() / 1000)) {
  return {
    object: "instagram",
    entry: [{ id: MI_IG_ID, time, changes: cambios }],
  };
}

/** Clave AES de prueba (32 bytes). */
export const CLAVE_PRUEBA = Buffer.alloc(32, 7);

export function cuenta(parcial: Partial<Cuenta> = {}): Cuenta {
  return {
    id: 1,
    ig_user_id: MI_IG_ID,
    nombre: "Mi cuenta",
    token_cifrado: null,
    token_expira: null,
    token_actualizado_en: null,
    n8n_webhook_url: "https://n8n.test/webhook/chat",
    activa: true,
    ...parcial,
  };
}

export function regla(parcial: Partial<Regla> = {}): Regla {
  return {
    id: 1,
    cuenta_id: 1,
    reel_id: null,
    palabra_clave: "guia",
    mensaje: "¡Hola {username}! Aquí tienes la guía: {link}",
    link: "https://ejemplo.com/guia",
    respuesta_publica: null,
    activa: true,
    ...parcial,
  };
}

interface OpcionesMensaje {
  mid?: string;
  texto?: string | null;
  remitente?: string;
  destinatario?: string;
  eco?: boolean;
  /** epoch ms */
  timestamp?: number;
  cuentaId?: string;
}

/** Un item de entry.messaging como lo manda Meta. */
export function itemMensaje(o: OpcionesMensaje = {}) {
  const eco = o.eco ?? false;
  return {
    sender: { id: o.remitente ?? (eco ? MI_IG_ID : "IGSID-ANA") },
    recipient: { id: o.destinatario ?? (eco ? "IGSID-ANA" : MI_IG_ID) },
    timestamp: o.timestamp ?? Date.now(),
    message: {
      mid: o.mid ?? `mid.${Math.random().toString(36).slice(2)}`,
      ...(o.texto === null ? { attachments: [{ type: "image" }] } : { text: o.texto ?? "hola, ¿precio?" }),
      ...(eco ? { is_echo: true } : {}),
    },
  };
}

export function payloadMensajes(items = [itemMensaje()], cuentaId = MI_IG_ID) {
  return { object: "instagram", entry: [{ id: cuentaId, time: Date.now(), messaging: items }] };
}
