import type { Regla } from "@/lib/db/tipos";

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

export function regla(parcial: Partial<Regla> = {}): Regla {
  return {
    id: 1,
    reel_id: null,
    palabra_clave: "guia",
    mensaje: "¡Hola {username}! Aquí tienes la guía: {link}",
    link: "https://ejemplo.com/guia",
    respuesta_publica: null,
    activa: true,
    ...parcial,
  };
}
