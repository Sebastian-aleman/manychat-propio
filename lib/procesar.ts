import type { EventoComentario } from "@/lib/instagram/webhook";

/**
 * Punto de entrada del procesamiento en segundo plano.
 * (Paso 3: stub. El motor de reglas se conecta en el paso 4.)
 */
export async function procesarEventos(eventos: EventoComentario[]): Promise<void> {
  for (const evento of eventos) {
    console.log("[webhook] comentario recibido", evento.commentId);
  }
}
