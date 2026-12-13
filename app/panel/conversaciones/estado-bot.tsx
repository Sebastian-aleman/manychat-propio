import type { Conversacion } from "@/lib/db/tipos";
import { fechaCorta } from "@/lib/panel";
import { cambiarEstadoBot } from "./acciones";
import { BotonEnviar } from "../_cliente";
import { Insignia } from "../_ui";

export function estadoBot(c: Conversacion, ahora = new Date()): "activo" | "pausado" | "apagado" {
  if (!c.bot_activo) return "apagado";
  if (c.bot_pausado_hasta && new Date(c.bot_pausado_hasta) > ahora) return "pausado";
  return "activo";
}

export function InsigniaBot({ c }: { c: Conversacion }) {
  const e = estadoBot(c);
  if (e === "activo") return <Insignia tono="verde">Bot activo</Insignia>;
  if (e === "pausado") return <Insignia tono="ambar">Pausado hasta {fechaCorta(c.bot_pausado_hasta)}</Insignia>;
  return <Insignia tono="gris">Bot pausado</Insignia>;
}

export function BotonBot({ c, volver }: { c: Conversacion; volver: string }) {
  const activo = estadoBot(c) === "activo";
  return (
    <form action={cambiarEstadoBot}>
      <input type="hidden" name="id" value={c.id} />
      <input type="hidden" name="activo" value={activo ? "0" : "1"} />
      <input type="hidden" name="volver" value={volver} />
      <BotonEnviar variante={activo ? "peligro" : "secundario"} className="!py-1" pendiente={activo ? "Pausando…" : "Reactivando…"}>
        {activo ? "Pausar bot" : "Reactivar bot"}
      </BotonEnviar>
    </form>
  );
}
