import { requerirAdmin } from "@/lib/auth";
import { contextoPanel, fechaCorta } from "@/lib/panel";
import { Insignia, Tarjeta, Titulo } from "../_ui";

const DIA_MS = 24 * 60 * 60 * 1000;

function estadoToken(tiene: boolean, expira: string | null) {
  if (!tiene) return { texto: "Sin token", tono: "rojo" as const };
  if (!expira) return { texto: "Vencimiento desconocido", tono: "ambar" as const };
  const dias = Math.floor((new Date(expira).getTime() - Date.now()) / DIA_MS);
  if (dias < 0) return { texto: "Vencido", tono: "rojo" as const };
  if (dias < 10) return { texto: `Vence en ${dias} día(s)`, tono: "ambar" as const };
  return { texto: `Vigente (${dias} días)`, tono: "verde" as const };
}

export default async function Cuentas() {
  await requerirAdmin();
  const { cuentas } = await contextoPanel();

  return (
    <>
      <Titulo>Cuentas</Titulo>
      <ul className="flex flex-col gap-3">
        {cuentas.map((c) => {
          const t = estadoToken(c.tiene_token, c.token_expira);
          return (
            <li key={c.id}>
              <Tarjeta>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{c.nombre}</span>
                  <Insignia tono={c.activa ? "verde" : "gris"}>{c.activa ? "Activa" : "Inactiva"}</Insignia>
                  <Insignia tono={t.tono}>{t.texto}</Insignia>
                </div>
                <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
                  <dt className="text-slate-500">ID de Instagram</dt>
                  <dd className="break-all">{c.ig_user_id}</dd>
                  <dt className="text-slate-500">Token vence</dt>
                  <dd>{fechaCorta(c.token_expira)}</dd>
                  <dt className="text-slate-500">Token renovado</dt>
                  <dd>{fechaCorta(c.token_actualizado_en)}</dd>
                  <dt className="text-slate-500">Webhook de n8n</dt>
                  <dd className="break-all">{c.n8n_webhook_url ?? <span className="text-amber-700">Sin configurar (el chatbot no responde)</span>}</dd>
                </dl>
              </Tarjeta>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-xs text-slate-500">
        Para dar de alta una cuenta, cambiar su token o su URL de n8n usa <code>npm run cuenta:alta</code> (ver README).
      </p>
    </>
  );
}
