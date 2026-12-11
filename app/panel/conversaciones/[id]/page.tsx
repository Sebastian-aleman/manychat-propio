import { notFound } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { mensajesDeConversacion, obtenerConversacionPanel } from "@/lib/db/panel";
import { contextoPanel, fechaCorta } from "@/lib/panel";
import { BotonBot, InsigniaBot } from "../estado-bot";
import { EnlaceBoton, Titulo, Vacio } from "../../_ui";

const ORIGEN = { usuario: "", bot: "Bot", manual: "Tú (a mano)" } as const;

export default async function Conversacion({ params }: { params: Promise<{ id: string }> }) {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  if (!actual) return null;
  const { id } = await params;
  const c = await obtenerConversacionPanel(db, actual.id, Number(id));
  if (!c) notFound();
  const mensajes = await mensajesDeConversacion(db, c.id);
  const ruta = `/panel/conversaciones/${c.id}`;

  return (
    <>
      <Titulo accion={<EnlaceBoton href="/panel/conversaciones" variante="secundario">Volver</EnlaceBoton>}>
        {c.username ? `@${c.username}` : `Usuario ${c.ig_scoped_id}`}
      </Titulo>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <InsigniaBot c={c} />
        <BotonBot c={c} volver={ruta} />
      </div>
      {mensajes.length === 0 && <Vacio>Sin mensajes.</Vacio>}
      <ol className="flex flex-col gap-2">
        {mensajes.map((m) => {
          const saliente = m.direccion === "saliente";
          return (
            <li key={m.id} className={`flex ${saliente ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                  saliente ? (m.origen === "manual" ? "bg-sky-100 text-sky-950" : "bg-slate-900 text-white") : "border border-slate-200 bg-white"
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{m.texto ?? "[adjunto]"}</p>
                <p className={`mt-1 text-[11px] ${saliente && m.origen === "bot" ? "text-slate-300" : "text-slate-500"}`}>
                  {[ORIGEN[m.origen], fechaCorta(m.fecha), m.estado === "error" ? "error" : ""].filter(Boolean).join(" · ")}
                </p>
                {m.error && <p className="mt-1 text-[11px] text-red-500">{m.error}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
