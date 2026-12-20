import type { Disparador, Regla } from "@/lib/db/tipos";
import { armarMensajeBoton, armarMensajeDm, llenarPlantilla, variantesPublicas } from "@/lib/motor/plantilla";
import { buscarRegla, buscarReglaMensaje } from "@/lib/motor/reglas";

/** Lo que se simula en el modo prueba del panel. Nada de esto llama a Meta ni escribe en la base. */
export interface EntradaSimulacion {
  disparador: Disparador;
  texto: string;
  /** Reel donde se "comenta" (solo para comentarios). null = no se sabe / otro. */
  mediaId: string | null;
  username: string;
}

export interface Simulacion {
  regla: Regla | null;
  /** Primer mensaje con botón (si la regla lo usa). */
  boton: { texto: string; boton: string } | null;
  /** El DM con el texto, link y archivo (el "kit"). */
  kit: string | null;
  /** El link del archivo no se puede armar porque falta APP_URL. */
  archivoSinLink: boolean;
  /** Variantes de respuesta pública, ya con {username}. Solo se publica una, al azar (y solo en comentarios). */
  respuestasPublicas: string[];
  notas: string[];
}

export function simular<R extends Regla>(reglas: R[], e: EntradaSimulacion, urlBase: string | null): Simulacion & { regla: R | null } {
  const texto = e.texto.trim();
  const username = e.username.trim().replace(/^@/, "") || "usuario_prueba";
  const regla =
    e.disparador === "comentario"
      ? (buscarRegla(reglas, texto, e.mediaId?.trim() || null) as R | null)
      : (buscarReglaMensaje(reglas, e.disparador, texto || null) as R | null);

  const notas: string[] = [];
  if (!regla) {
    const apagadas = reglas.filter((r) => !r.activa).length;
    notas.push("Ninguna regla activa coincide: no se mandaría nada.");
    if (e.disparador !== "comentario") notas.push("Por DM o historia, si el bot de la conversación está activo, el mensaje pasaría al chatbot de n8n.");
    if (apagadas) notas.push(`Hay ${apagadas} regla(s) apagada(s) que no se revisan.`);
    return { regla: null, boton: null, kit: null, archivoSinLink: false, respuestasPublicas: [], notas };
  }

  const dm = armarMensajeDm(regla, username, urlBase);
  const boton = regla.con_boton ? armarMensajeBoton(regla, username) : null;
  const publicas = e.disparador === "comentario" ? variantesPublicas(regla).map((v) => llenarPlantilla(v, { username })) : [];

  if (regla.reel_id?.trim() && e.disparador === "comentario") notas.push(`Regla del reel ${regla.reel_id.trim()}: en ese reel gana sobre las globales.`);
  if (e.disparador === "comentario") {
    notas.push("Se mandaría como private reply (solo una por comentario, hasta 7 días después).");
  } else {
    notas.push("Se mandaría como mensaje normal (dentro de las 24 h desde el último mensaje de la persona).");
  }
  if (boton) notas.push(`El kit se entrega cuando la persona toca “${boton.boton}”.${regla.pedir_seguir ? " Antes se revisa si sigue la cuenta; si no, se le pide que la siga." : ""}`);
  if (regla.no_repetir !== false) notas.push("Si esa persona ya recibió esta regla antes, no se le manda otra vez (queda como “repetido”).");
  if (dm.archivoSinLink) notas.push("Falta APP_URL: el link del archivo no se puede poner.");
  if (publicas.length > 1) notas.push(`La respuesta pública se elige al azar entre ${publicas.length} variantes.`);
  return { regla, boton, kit: dm.texto, archivoSinLink: dm.archivoSinLink, respuestasPublicas: publicas, notas };
}
