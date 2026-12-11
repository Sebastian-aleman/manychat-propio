import { obtenerDependencias } from "@/lib/dependencias";
import type { EventoComentario } from "@/lib/instagram/webhook";
import { procesarComentarios } from "@/lib/motor/procesar-comentario";

/** Punto de entrada del procesamiento en segundo plano (llamado desde el webhook). */
export async function procesarEventos(eventos: EventoComentario[]): Promise<void> {
  const { repo, cliente, igUserId } = obtenerDependencias();
  await procesarComentarios(eventos, { repo, cliente, igUserId });
}
