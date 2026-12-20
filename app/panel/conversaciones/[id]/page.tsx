import { notFound } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { horasDePausa, VENTANA_24H_MS } from "@/lib/chatbot/procesar-mensaje";
import { MAX_TEXTO_MANUAL } from "@/lib/chatbot/responder-manual";
import { pausaBotHoras } from "@/lib/config";
import { mensajesDeConversacion, obtenerConversacionPanel } from "@/lib/db/panel";
import { contextoPanel, fechaCorta } from "@/lib/panel";
import { actualizarPerfil, responderConversacion } from "../acciones";
import { Avatar, nombreConversacion } from "../avatar";
import { BotonBot, InsigniaBot } from "../estado-bot";
import { BotonEnviar } from "../../_cliente";
import { Aviso, EnlaceBoton, Insignia, Titulo, Vacio, claseInput } from "../../_ui";

const ORIGEN = { usuario: "", bot: "Bot", regla: "Regla", manual: "Tú (desde Instagram)", panel: "Tú (desde el panel)" } as const;

export default async function Conversacion({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  await requerirAdmin();
  const [{ db, actual }, { id }, { ok, error }] = await Promise.all([contextoPanel(), params, searchParams]);
  if (!actual) return null;
  const c = await obtenerConversacionPanel(db, actual.id, Number(id));
  if (!c) notFound();
  const mensajes = await mensajesDeConversacion(db, c.id);
  const ruta = `/panel/conversaciones/${c.id}`;
  const ahora = new Date();
  const cierra = c.ultimo_mensaje_usuario ? new Date(new Date(c.ultimo_mensaje_usuario).getTime() + VENTANA_24H_MS) : null;
  const ventanaAbierta = Boolean(cierra && cierra > ahora);
  const horas = horasDePausa({ ...actual, token_cifrado: null }, pausaBotHoras());

  return (
    <>
      <Titulo accion={<EnlaceBoton href="/panel/conversaciones" variante="secundario">Volver</EnlaceBoton>}>
        <span className="flex items-center gap-3">
          <Avatar c={c} tamano={44} />
          <span className="flex flex-col">
            <span>{nombreConversacion(c)}</span>
            {c.nombre && <span className="text-sm font-normal text-slate-500">{c.nombre}</span>}
          </span>
        </span>
      </Titulo>
      {ok === "enviado" && <Aviso tono="verde">Mensaje enviado. El bot queda pausado {horas} h en esta conversación.</Aviso>}
      {error && <Aviso>{error}</Aviso>}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <InsigniaBot c={c} />
          {c.sigue_cuenta === true && <Insignia tono="azul">Te sigue</Insignia>}
          {c.sigue_cuenta === false && <Insignia>No te sigue</Insignia>}
        </div>
        <div className="flex flex-wrap gap-2">
          <form action={actualizarPerfil}>
            <input type="hidden" name="id" value={c.id} />
            <input type="hidden" name="volver" value={ruta} />
            <BotonEnviar variante="secundario" className="!py-1" pendiente="Cargando…">
              Actualizar perfil
            </BotonEnviar>
          </form>
          <BotonBot c={c} volver={ruta} />
        </div>
      </div>

      {mensajes.length === 0 && <Vacio>Sin mensajes.</Vacio>}
      <ol className="flex flex-col gap-2">
        {mensajes.map((m) => {
          const saliente = m.direccion === "saliente";
          const mio = m.origen === "manual" || m.origen === "panel";
          return (
            <li key={m.id} className={`flex ${saliente ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                  saliente ? (mio ? "bg-sky-100 text-sky-950" : "bg-slate-900 text-white") : "border border-slate-200 bg-white"
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{m.texto ?? "[adjunto]"}</p>
                <p className={`mt-1 text-[11px] ${saliente && !mio ? "text-slate-300" : "text-slate-500"}`}>
                  {[ORIGEN[m.origen], fechaCorta(m.fecha), m.estado === "error" ? "error" : m.estado === "enviando" ? "enviando" : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {m.error && <p className="mt-1 text-[11px] text-red-500">{m.error}</p>}
              </div>
            </li>
          );
        })}
      </ol>

      <form action={responderConversacion} className="sticky bottom-0 mt-6 flex flex-col gap-2 border-t border-slate-200 bg-slate-50/95 py-3 backdrop-blur">
        <input type="hidden" name="id" value={c.id} />
        <textarea
          name="texto"
          rows={2}
          required
          maxLength={MAX_TEXTO_MANUAL}
          disabled={!ventanaAbierta}
          placeholder={ventanaAbierta ? "Escribe tu respuesta…" : "Fuera de la ventana de 24 h"}
          className={`${claseInput} disabled:bg-slate-100`}
          aria-label="Respuesta"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            {ventanaAbierta
              ? `Puedes responder hasta ${fechaCorta(cierra!.toISOString())} (24 h desde su último mensaje). Al enviar, el bot se pausa ${horas} h.`
              : "Instagram solo deja escribir dentro de las 24 h desde el último mensaje de la persona."}
          </span>
          <BotonEnviar disabled={!ventanaAbierta} pendiente="Enviando…">
            Enviar
          </BotonEnviar>
        </div>
      </form>
    </>
  );
}
