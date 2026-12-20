import { requerirAdmin } from "@/lib/auth";
import { configLoginMeta, pausaBotHoras } from "@/lib/config";
import { contextoPanel, fechaCorta } from "@/lib/panel";
import { textoEstadoToken } from "@/lib/tareas/revisar-tokens";
import { guardarCuenta } from "./acciones";
import { BotonEnviar } from "../_cliente";
import { Aviso, Campo, Insignia, Tarjeta, Titulo, claseBoton, claseInput } from "../_ui";

export default async function Cuentas({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requerirAdmin();
  const [{ cuentas }, { ok, error }] = await Promise.all([contextoPanel(), searchParams]);
  const loginListo = configLoginMeta() !== null;
  const pausaDefecto = pausaBotHoras();

  return (
    <>
      <Titulo
        accion={
          loginListo ? (
            // Ruta de servidor (redirige a Meta): enlace normal, no <Link>.
            <a href="/api/meta/conectar" className={claseBoton("primario")}>
              Conectar con Facebook
            </a>
          ) : undefined
        }
      >
        Cuentas
      </Titulo>
      {ok && <Aviso tono="verde">{ok}</Aviso>}
      {error && <Aviso>{error}</Aviso>}
      {!loginListo && (
        <Aviso tono="ambar">
          Para conectar cuentas desde aquí con el login de Meta configura META_APP_ID, IG_APP_SECRET y APP_URL (ver README, sección 3).
          Mientras tanto puedes usar <code>npm run cuenta:alta</code>.
        </Aviso>
      )}
      <ul className="flex flex-col gap-3">
        {cuentas.map((c) => {
          const t = textoEstadoToken(c.tiene_token, c.token_expira, new Date());
          return (
            <li key={c.id} id={`cuenta-${c.id}`}>
              <Tarjeta>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{c.nombre}</span>
                  {c.username && <span className="text-sm text-slate-500">@{c.username}</span>}
                  <Insignia tono={c.activa ? "verde" : "gris"}>{c.activa ? "Activa" : "Inactiva"}</Insignia>
                  <Insignia tono={c.token_error ? "rojo" : t.tono}>{c.token_error ? "Token rechazado" : t.texto}</Insignia>
                  <Insignia>{c.conectada_con === "facebook_login" ? "Facebook Login" : "Token de sistema"}</Insignia>
                </div>
                {c.token_error && (
                  <Aviso>
                    Meta rechazó el token: {c.token_error}. {loginListo ? "Vuelve a conectarla con “Conectar con Facebook”." : "Vuelve a registrarla con npm run cuenta:alta."}
                  </Aviso>
                )}
                <dl className="mb-4 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
                  <dt className="text-slate-500">ID de Instagram</dt>
                  <dd className="break-all">{c.ig_user_id}</dd>
                  <dt className="text-slate-500">Token</dt>
                  <dd>
                    {c.token_expira ? `vence ${fechaCorta(c.token_expira)}` : "no caduca"} · actualizado {fechaCorta(c.token_actualizado_en)}
                  </dd>
                </dl>
                <form action={guardarCuenta} className="flex flex-col gap-3">
                  <input type="hidden" name="id" value={c.id} />
                  <Campo etiqueta="Nombre en el panel">
                    <input name="nombre" required maxLength={80} defaultValue={c.nombre} className={claseInput} />
                  </Campo>
                  <Campo etiqueta="Webhook de n8n (chatbot)" ayuda="Vacío = el bot no responde los DMs de esta cuenta (las reglas siguen funcionando).">
                    <input name="n8n_webhook_url" type="url" defaultValue={c.n8n_webhook_url ?? ""} placeholder="https://tu-n8n/webhook/..." className={claseInput} />
                  </Campo>
                  <Campo etiqueta="Pausa del bot al contestar a mano (horas)" ayuda={`Vacío = ${pausaDefecto} h (PAUSA_BOT_HORAS).`}>
                    <input name="pausa_bot_horas" type="number" min={1} max={720} defaultValue={c.pausa_bot_horas ?? ""} className={`${claseInput} sm:w-40`} />
                  </Campo>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="activa" defaultChecked={c.activa} className="h-4 w-4" />
                    Cuenta activa (si la apagas, se ignoran sus comentarios y mensajes)
                  </label>
                  <div>
                    <BotonEnviar variante="secundario" pendiente="Guardando…">
                      Guardar
                    </BotonEnviar>
                  </div>
                </form>
              </Tarjeta>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-xs text-slate-500">
        Cada cuenta tiene sus propias reglas, envíos y conversaciones: cámbiala con el selector de arriba. Conectar otra vez una
        cuenta que ya existe solo renueva su token (conserva reglas, n8n y ajustes).
      </p>
    </>
  );
}
