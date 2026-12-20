import { sinAlertas, type Alertador } from "@/lib/alertas";
import type { Conversacion, Cuenta, Repositorio } from "@/lib/db/tipos";
import type { EventoMensaje } from "@/lib/instagram/webhook";
import type { ClienteInstagram } from "@/lib/instagram/tipos";
import { describirError } from "@/lib/motor/procesar-comentario";
import type { ClienteN8n, PeticionN8n } from "@/lib/n8n";
import { buscarReglaMensaje } from "@/lib/motor/reglas";
import { leerPayloadKit } from "@/lib/motor/plantilla";
import { registrarContactoSinFallar } from "@/lib/motor/procesar-comentario";
import { entregarKit, enviarPorRegla, extraerEmail, type ResultadoRegla } from "./reglas-mensaje";

/** Ventana estándar de mensajería: solo se responde dentro de las 24 h del último mensaje del usuario. */
export const VENTANA_24H_MS = 24 * 60 * 60 * 1000;
/** Mensajes previos que se mandan a n8n como contexto. */
export const LIMITE_HISTORIAL = 10;
/** Un eco cuenta como "de la app" si el mismo texto se envió desde la app en estos minutos. */
export const VENTANA_ECO_MS = 10 * 60 * 1000;

export interface DependenciasChatbot {
  repo: Repositorio;
  cliente: ClienteInstagram;
  cuenta: Cuenta;
  n8n: ClienteN8n;
  alertar?: Alertador;
  ahora?: () => Date;
  /** Horas que se pausa el bot cuando contestas a mano (PAUSA_BOT_HORAS). */
  pausaBotHoras: number;
  /** Espera antes de re-chequear un eco no reconocido (la app pudo no haber guardado aún el envío). */
  esperaEcoMs?: number;
  /** Base pública para los links de las reglas (APP_URL). */
  urlBase?: string | null;
}

export type ResultadoMensaje =
  | { tipo: "duplicado" }
  | { tipo: "ignorado"; motivo: string }
  | { tipo: "eco_propio" }
  | { tipo: "respuesta_manual"; pausadoHasta: string }
  | { tipo: "sin_respuesta"; motivo: "sin_texto" | "bot_inactivo" | "bot_pausado" | "sin_n8n" | "respuesta_vacia" }
  | { tipo: "fuera_de_ventana" }
  | { tipo: "error_n8n"; error: string }
  | { tipo: "error_envio"; error: string }
  | { tipo: "respondido"; texto: string; pausado: boolean }
  | ResultadoRegla;

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

function pausado(conv: Conversacion, ahora: Date): boolean {
  return Boolean(conv.bot_pausado_hasta && new Date(conv.bot_pausado_hasta) > ahora);
}

export function horasDespues(ahora: Date, horas: number): string {
  return new Date(ahora.getTime() + horas * 3600 * 1000).toISOString();
}

/** Horas de pausa al contestar a mano: las de la cuenta o, si no tiene, PAUSA_BOT_HORAS. */
export function horasDePausa(cuenta: Cuenta, porDefecto: number): number {
  return cuenta.pausa_bot_horas && cuenta.pausa_bot_horas > 0 ? cuenta.pausa_bot_horas : porDefecto;
}

/** El perfil (foto, @usuario) se vuelve a pedir a Meta si tiene más de esto. */
export const VIGENCIA_PERFIL_MS = 24 * 60 * 60 * 1000;

/**
 * Pide @usuario, nombre y foto a la API de perfil y los guarda en la conversación. Solo si faltan o
 * tienen más de 24 h (la URL de la foto caduca). Nunca lanza: sin perfil, el panel muestra el ID.
 */
export async function refrescarPerfil(
  deps: Pick<DependenciasChatbot, "repo" | "cliente" | "ahora">,
  conv: Conversacion,
  forzar = false,
): Promise<void> {
  const ahora = deps.ahora?.() ?? new Date();
  const ultimo = conv.perfil_actualizado_en ? new Date(conv.perfil_actualizado_en).getTime() : 0;
  if (!forzar && ahora.getTime() - ultimo < VIGENCIA_PERFIL_MS) return;
  try {
    const p = await deps.cliente.obtenerPerfil({ igsid: conv.ig_scoped_id });
    await deps.repo.actualizarConversacion(conv.id, {
      ...(p.username ? { username: p.username } : {}),
      nombre: p.nombre,
      foto_url: p.foto,
      sigue_cuenta: p.sigueCuenta,
      perfil_actualizado_en: ahora.toISOString(),
    });
  } catch (error) {
    console.warn(`[chatbot] no se pudo leer el perfil de ${conv.ig_scoped_id}: ${describirError(error)}`);
    // Se anota igual para no pedirlo en cada mensaje si Meta no lo da.
    await deps.repo.actualizarConversacion(conv.id, { perfil_actualizado_en: ahora.toISOString() }).catch(() => {});
  }
}

export async function procesarMensaje(evento: EventoMensaje, deps: DependenciasChatbot): Promise<ResultadoMensaje> {
  const { cuenta } = deps;
  if (evento.esEco || evento.remitenteId === cuenta.ig_user_id) return procesarEco(evento, deps);
  if (!evento.remitenteId) return { tipo: "ignorado", motivo: "sin remitente" };
  return procesarEntrante(evento, deps);
}

/**
 * Eco = mensaje que salió de la cuenta. Si lo mandó esta app (bot o private reply) se ignora.
 * Si no, lo escribiste tú desde Instagram: se guarda y se pausa el bot en esa conversación.
 */
async function procesarEco(evento: EventoMensaje, deps: DependenciasChatbot): Promise<ResultadoMensaje> {
  const { repo, cuenta } = deps;
  const ahora = () => deps.ahora?.() ?? new Date();
  const usuario = evento.destinatarioId;
  if (!usuario || usuario === cuenta.ig_user_id) return { tipo: "ignorado", motivo: "eco sin destinatario" };

  const consulta = () =>
    repo.esEnvioDeLaApp(cuenta.id, {
      mid: evento.mid,
      texto: evento.texto,
      desde: new Date(ahora().getTime() - VENTANA_ECO_MS),
    });

  if (await consulta()) return { tipo: "eco_propio" };
  // El eco puede llegar antes de que la app guarde el mid que le devolvió Meta: se re-chequea una vez.
  if (deps.esperaEcoMs) {
    await esperar(deps.esperaEcoMs);
    if (await consulta()) return { tipo: "eco_propio" };
  }

  const conv = await repo.obtenerOCrearConversacion(cuenta.id, usuario);
  const fecha = (evento.fecha ?? ahora()).toISOString();
  const id = await repo.insertarMensaje({
    cuenta_id: cuenta.id,
    conversacion_id: conv.id,
    mid: evento.mid,
    direccion: "saliente",
    origen: "manual",
    texto: evento.texto,
    estado: "enviado",
    fecha,
  });
  if (id === null) return { tipo: "duplicado" };

  const pausadoHasta = horasDespues(ahora(), horasDePausa(cuenta, deps.pausaBotHoras));
  await repo.actualizarConversacion(conv.id, {
    bot_pausado_hasta: pausadoHasta,
    ultimo_mensaje_texto: evento.texto ?? "[adjunto]",
    ultimo_mensaje_en: fecha,
  });
  console.log(`[chatbot] respuesta manual en ${usuario}: bot pausado hasta ${pausadoHasta}`);
  return { tipo: "respuesta_manual", pausadoHasta };
}

async function procesarEntrante(evento: EventoMensaje, deps: DependenciasChatbot): Promise<ResultadoMensaje> {
  const { repo, cuenta, cliente, n8n } = deps;
  const alertar = deps.alertar ?? sinAlertas;
  const ahora = () => deps.ahora?.() ?? new Date();
  const remitente = evento.remitenteId!;
  const fecha = (evento.fecha ?? ahora()).toISOString();

  // 1. Guardar el entrante; el mid único evita procesarlo dos veces.
  const conv = await repo.obtenerOCrearConversacion(cuenta.id, remitente);
  const idEntrante = await repo.insertarMensaje({
    cuenta_id: cuenta.id,
    conversacion_id: conv.id,
    mid: evento.mid,
    direccion: "entrante",
    origen: "usuario",
    texto: evento.texto,
    estado: "recibido",
    fecha,
  });
  if (idEntrante === null) return { tipo: "duplicado" };

  // El perfil se pide a la vez que se responde (no retrasa la respuesta) y se espera al final.
  const perfil = refrescarPerfil(deps, conv);
  try {
    return await responderEntrante(evento, deps, conv, idEntrante, fecha);
  } finally {
    await perfil;
  }
}

async function responderEntrante(
  evento: EventoMensaje,
  deps: DependenciasChatbot,
  conv: Conversacion,
  idEntrante: number,
  fecha: string,
): Promise<ResultadoMensaje> {
  const { repo, cuenta, cliente, n8n } = deps;
  const alertar = deps.alertar ?? sinAlertas;
  const ahora = () => deps.ahora?.() ?? new Date();
  const remitente = evento.remitenteId!;

  const ultimoUsuario =
    conv.ultimo_mensaje_usuario && conv.ultimo_mensaje_usuario > fecha ? conv.ultimo_mensaje_usuario : fecha;
  await repo.actualizarConversacion(conv.id, {
    ultimo_mensaje_usuario: ultimoUsuario,
    ultimo_mensaje_texto: evento.texto ?? "[adjunto]",
    ultimo_mensaje_en: fecha,
  });

  const sinRespuesta = async (motivo: Extract<ResultadoMensaje, { tipo: "sin_respuesta" }>["motivo"]) => {
    await repo.actualizarMensaje(idEntrante, { estado: "sin_respuesta" });
    return { tipo: "sin_respuesta", motivo } as const;
  };

  // Lista de contactos: quien escribe queda guardado (y su correo, si lo manda).
  await registrarContactoSinFallar(repo, {
    cuenta_id: cuenta.id,
    ig_user_id: remitente,
    username: conv.username,
    origen: evento.historia ? "historia" : "dm",
    regla_id: null,
    media_id: null,
    fecha,
  });
  const email = extraerEmail(evento.texto);
  if (email) {
    await repo.guardarEmailContacto(cuenta.id, remitente, email, fecha).catch((e) => console.error("[contactos] email", describirError(e)));
  }

  // Tocó el botón de una regla: se entrega el kit (aunque el bot esté pausado: lo pidió la persona).
  const kit = leerPayloadKit(evento.payload);
  if (kit) {
    const r = await entregarKit(deps, conv, kit, evento);
    await repo.actualizarMensaje(idEntrante, { estado: r.estado === "error" ? "error" : "respondido", error: r.error ?? null });
    return r;
  }

  // Reglas por DM, respuesta a historia o mención en historia (antes que n8n).
  if (conv.bot_activo && !pausado(conv, ahora())) {
    const disparador = evento.historia === "mencion" ? "historia_mencion" : evento.historia === "respuesta" ? "historia_respuesta" : "dm";
    const regla = buscarReglaMensaje(await repo.reglasActivas(cuenta.id), disparador, evento.texto);
    const repetida = regla && regla.no_repetir !== false && (await repo.yaRecibioRegla(cuenta.id, regla.id, remitente));
    if (regla && !repetida) {
      const r = await enviarPorRegla(deps, conv, regla);
      if (r.estado === "enviado") {
        await registrarContactoSinFallar(repo, {
          cuenta_id: cuenta.id,
          ig_user_id: remitente,
          username: conv.username,
          origen: evento.historia ? "historia" : "dm",
          regla_id: regla.id,
          media_id: null,
          fecha,
        });
      }
      await repo.actualizarMensaje(idEntrante, { estado: r.estado === "error" ? "error" : "respondido", error: r.error ?? null });
      return r;
    }
  }

  // 2. ¿Le toca al bot?
  if (!evento.texto) return sinRespuesta("sin_texto");
  if (!conv.bot_activo) return sinRespuesta("bot_inactivo");
  if (pausado(conv, ahora())) return sinRespuesta("bot_pausado");
  if (!cuenta.n8n_webhook_url) {
    console.warn(`[chatbot] la cuenta ${cuenta.nombre} no tiene n8n_webhook_url`);
    return sinRespuesta("sin_n8n");
  }

  // 3. Pedir la respuesta a n8n.
  const historial = await repo.historial(conv.id, LIMITE_HISTORIAL, idEntrante);
  const peticion: PeticionN8n = {
    cuenta_id: cuenta.id,
    ig_user_id: cuenta.ig_user_id,
    remitente_id: remitente,
    texto: evento.texto,
    mid: evento.mid,
    fecha,
    // Para n8n: lo escrito desde el panel es "manual" y lo que mandó una regla es "bot" (el contrato no cambia).
    historial: historial.map((m) => ({ direccion: m.direccion, origen: m.origen === "panel" ? "manual" : m.origen === "regla" ? "bot" : m.origen, texto: m.texto, fecha: m.fecha })),
  };

  let respuesta: string;
  let pausar: boolean;
  try {
    const r = await n8n.pedirRespuesta(cuenta.n8n_webhook_url, peticion);
    respuesta = r.respuesta.trim();
    pausar = r.pausar_bot === true;
  } catch (error) {
    const msg = describirError(error);
    await repo.actualizarMensaje(idEntrante, { estado: "error", error: msg });
    await alertar({ tipo: "n8n_fallo", cuenta: cuenta.nombre, mensaje: `Mensaje ${evento.mid} de ${remitente}: ${msg}` });
    return { tipo: "error_n8n", error: msg };
  }

  const pausarSiPidio = async () => {
    if (pausar) {
      await repo.actualizarConversacion(conv.id, { bot_pausado_hasta: horasDespues(ahora(), horasDePausa(cuenta, deps.pausaBotHoras)) });
    }
  };

  if (!respuesta) {
    await pausarSiPidio();
    return sinRespuesta("respuesta_vacia");
  }

  // 4. Mientras n8n pensaba pudiste contestar a mano o pausar desde el panel: se vuelve a mirar.
  const actual = (await repo.obtenerConversacion(conv.id)) ?? conv;
  if (!actual.bot_activo || pausado(actual, ahora())) return sinRespuesta("bot_pausado");

  // 5. Ventana de 24 h desde el último mensaje del usuario.
  const ultimo = new Date(actual.ultimo_mensaje_usuario ?? ultimoUsuario);
  if (ahora().getTime() - ultimo.getTime() > VENTANA_24H_MS) {
    await repo.actualizarMensaje(idEntrante, { estado: "error", error: "Fuera de la ventana de 24 h: no se envió" });
    return { tipo: "fuera_de_ventana" };
  }

  // 6. Enviar. El saliente se guarda ANTES de enviar para reconocer su eco aunque llegue muy rápido.
  const idSaliente = await repo.insertarMensaje({
    cuenta_id: cuenta.id,
    conversacion_id: conv.id,
    mid: null,
    direccion: "saliente",
    origen: "bot",
    texto: respuesta,
    estado: "enviando",
    fecha: ahora().toISOString(),
  });

  try {
    const r = await cliente.enviarMensaje({ igUserId: cuenta.ig_user_id, recipientId: remitente, texto: respuesta });
    if (idSaliente !== null) await repo.actualizarMensaje(idSaliente, { estado: "enviado", mid: r.messageId });
    await repo.actualizarMensaje(idEntrante, { estado: "respondido" });
    await repo.actualizarConversacion(conv.id, { ultimo_mensaje_texto: respuesta, ultimo_mensaje_en: ahora().toISOString() });
  } catch (error) {
    const msg = describirError(error);
    if (idSaliente !== null) await repo.actualizarMensaje(idSaliente, { estado: "error", error: msg });
    await repo.actualizarMensaje(idEntrante, { estado: "error", error: msg });
    await alertar({ tipo: "envio_fallido", cuenta: cuenta.nombre, mensaje: `No se pudo responder a ${remitente}: ${msg}` });
    return { tipo: "error_envio", error: msg };
  }

  await pausarSiPidio();
  return { tipo: "respondido", texto: respuesta, pausado: pausar };
}
