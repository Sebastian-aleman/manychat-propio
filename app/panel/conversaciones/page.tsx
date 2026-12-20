import Link from "next/link";
import { requerirAdmin } from "@/lib/auth";
import { listarConversaciones } from "@/lib/db/panel";
import { contextoPanel, fechaCorta, recortar } from "@/lib/panel";
import { Avatar, nombreConversacion } from "./avatar";
import { BotonBot, InsigniaBot } from "./estado-bot";
import { Tarjeta, Titulo, Vacio } from "../_ui";

export default async function Conversaciones() {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  if (!actual) return null;
  const conversaciones = await listarConversaciones(db, actual.id);

  return (
    <>
      <Titulo>Conversaciones</Titulo>
      {conversaciones.length === 0 && <Vacio>Todavía no te ha escrito nadie por DM.</Vacio>}
      <ul className="flex flex-col gap-2">
        {conversaciones.map((c) => (
          <li key={c.id}>
            <Tarjeta className="!p-3">
              <Link href={`/panel/conversaciones/${c.id}`} className="flex items-start gap-3">
                <Avatar c={c} />
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 truncate">
                      <span className="font-medium">{nombreConversacion(c)}</span>
                      {c.nombre && <span className="ml-2 text-sm text-slate-500">{c.nombre}</span>}
                    </span>
                    <span className="text-xs text-slate-500">{fechaCorta(c.ultimo_mensaje_en)}</span>
                  </div>
                  <p className="text-sm text-slate-600">{recortar(c.ultimo_mensaje_texto, 120) || "—"}</p>
                </div>
              </Link>
              <div className="mt-2 flex items-center justify-between gap-2">
                <InsigniaBot c={c} />
                <BotonBot c={c} volver="/panel/conversaciones" />
              </div>
            </Tarjeta>
          </li>
        ))}
      </ul>
    </>
  );
}
