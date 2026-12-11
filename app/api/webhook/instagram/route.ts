import { appSecret, verifyToken } from "@/lib/config";
import { validarFirma } from "@/lib/firma";
import { extraerComentarios, extraerMensajes, type PayloadWebhook } from "@/lib/instagram/webhook";
import { obtenerContexto } from "@/lib/dependencias";
import { procesarEventos } from "@/lib/procesar";
import { enSegundoPlano } from "@/lib/segundo-plano";

export const runtime = "nodejs"; // node:crypto
export const dynamic = "force-dynamic";
// n8n puede tardar hasta 25 s + las llamadas a Meta; after() corre dentro de este límite.
export const maxDuration = 60;

/** Verificación del webhook: Meta manda hub.mode, hub.verify_token y hub.challenge. */
export async function GET(req: Request): Promise<Response> {
  const params = new URL(req.url).searchParams;
  const modo = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  const esperado = verifyToken();

  if (modo === "subscribe" && esperado && token === esperado && challenge) {
    return new Response(challenge, { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

/** Eventos ("comments" y "messages"): valida firma, responde 200 rápido y procesa en segundo plano. */
export async function POST(req: Request): Promise<Response> {
  const cuerpoCrudo = await req.text();

  if (!validarFirma(cuerpoCrudo, req.headers.get("x-hub-signature-256"), appSecret())) {
    return new Response("Invalid signature", { status: 401 });
  }

  let payload: PayloadWebhook;
  try {
    payload = JSON.parse(cuerpoCrudo) as PayloadWebhook;
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const eventos = { comentarios: extraerComentarios(payload), mensajes: extraerMensajes(payload) };
  if (eventos.comentarios.length + eventos.mensajes.length > 0) {
    enSegundoPlano(async () => procesarEventos(eventos, obtenerContexto()));
  }

  return new Response("EVENT_RECEIVED", { status: 200 });
}
