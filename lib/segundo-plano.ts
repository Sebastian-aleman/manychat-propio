import { after } from "next/server";

/**
 * Ejecuta una tarea después de enviar la respuesta HTTP.
 * En Vercel, `after()` usa waitUntil, así que la función no se corta al responder.
 * Aislado en su propio módulo para poder mockearlo en tests.
 */
export function enSegundoPlano(tarea: () => Promise<void>): void {
  after(async () => {
    try {
      await tarea();
    } catch (error) {
      console.error("[segundo-plano] tarea falló", error);
    }
  });
}
