import { requerirAdmin } from "@/lib/auth";
import { type EnvioPanel, listarEnvios, reelsConEnvios } from "@/lib/db/panel";
import { contextoPanel, fechaCorta, mediaDeCuenta, recortar } from "@/lib/panel";
import { reintentarEnvio } from "./acciones";
import { BotonEnviar } from "../_cliente";
import { Aviso, Boton, Insignia, Tarjeta, Titulo, Vacio, claseInput } from "../_ui";

const RESULTADOS_REINTENTO: Record<string, { texto: string; tono: "verde" | "ambar" | "rojo" }> = {
  enviado: { texto: "Reintento enviado: el DM salió.", tono: "verde" },
  en_cola: { texto: "Meta volvió a rechazarlo con un error temporal: quedó en la cola de reintentos.", tono: "ambar" },
  error: { texto: "El reintento falló otra vez (mira el error del envío más reciente).", tono: "rojo" },
  ya_enviado: { texto: "Ese comentario ya tiene un DM enviado: no se manda otro (1 private reply por comentario).", tono: "ambar" },
  en_proceso: { texto: "Ese comentario se está procesando ahora mismo.", tono: "ambar" },
  expirado: { texto: "Pasaron más de 7 días desde el comentario: Meta ya no permite la private reply.", tono: "rojo" },
  no_existe: { texto: "No se encontró el comentario en esta cuenta.", tono: "rojo" },
  cuenta_inactiva: { texto: "La cuenta está desactivada.", tono: "rojo" },
  sin_regla: { texto: "Ya no hay una regla activa que coincida con ese comentario.", tono: "ambar" },
  repetido: { texto: "La persona ya recibió esa regla por otro comentario (no repetir).", tono: "ambar" },
};

const TIPOS_ERROR: Record<string, string> = {
  temporal: "temporal",
  incierto: "sin respuesta de Meta",
  token: "token",
  definitivo: "rechazado",
};

/** El botón va solo en el envío más reciente de cada comentario, si ninguno salió bien. */
function reintentables(envios: EnvioPanel[]): Set<number> {
  const ultimo = new Map<string, EnvioPanel>();
  const conExito = new Set<string>();
  for (const e of envios) {
    if (!e.comment_id || e.tipo !== "private_reply") continue;
    if (e.estado === "enviado") conExito.add(e.comment_id);
    const previo = ultimo.get(e.comment_id);
    if (!previo || previo.creado_en < e.creado_en) ultimo.set(e.comment_id, e);
  }
  return new Set(
    [...ultimo.values()]
      .filter((e) => e.estado === "error" && !conExito.has(e.comment_id!) && e.comentario?.resultado !== "enviado")
      .map((e) => e.id),
  );
}

export default async function Envios({
  searchParams,
}: {
  searchParams: Promise<{ reel?: string; estado?: string; regla?: string; reintento?: string }>;
}) {
  await requerirAdmin();
  const [{ db, actual }, { reel, estado, regla, reintento }] = await Promise.all([contextoPanel(), searchParams]);
  if (!actual) return null;
  const reglaId = Number(regla) || undefined;
  const [envios, reels, { media }] = await Promise.all([
    listarEnvios(db, actual.id, { mediaId: reel || undefined, estado: estado || undefined, reglaId }),
    reelsConEnvios(db, actual.id),
    mediaDeCuenta(actual.id),
  ]);
  const captions = new Map(media.map((m) => [m.id, m.caption]));
  const conBoton = reintentables(envios);
  const volver = `/panel/envios?${new URLSearchParams(Object.entries({ reel, estado, regla }).filter(([, v]) => v) as [string, string][])}`;
  const aviso = reintento ? RESULTADOS_REINTENTO[reintento] : undefined;

  return (
    <>
      <Titulo>Envíos</Titulo>
      {aviso && <Aviso tono={aviso.tono}>{aviso.texto}</Aviso>}
      <form className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto]" method="get">
        <select name="reel" defaultValue={reel ?? ""} className={claseInput} aria-label="Reel">
          <option value="">Todos los reels</option>
          {reels.map((id) => (
            <option key={id} value={id}>
              {recortar(captions.get(id), 50) || `Reel ${id}`}
            </option>
          ))}
        </select>
        <select name="estado" defaultValue={estado ?? ""} className={claseInput} aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="enviado">Enviados</option>
          <option value="error">Con error</option>
        </select>
        {reglaId && <input type="hidden" name="regla" value={reglaId} />}
        <Boton variante="secundario">Filtrar</Boton>
      </form>

      {envios.length === 0 && <Vacio>No hay envíos con esos filtros.</Vacio>}
      <ul className="flex flex-col gap-2">
        {envios.map((e) => {
          const enCola = e.estado === "error" && e.comentario?.resultado === "reintentar";
          return (
            <li key={e.id}>
              <Tarjeta className="!p-3">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-sm">
                  <Insignia tono={e.estado === "enviado" ? "verde" : enCola ? "ambar" : "rojo"}>
                    {e.estado === "enviado" ? "Enviado" : enCola ? "En cola" : "Error"}
                  </Insignia>
                  {e.tipo !== "private_reply" && <Insignia tono="azul">{e.tipo === "kit" ? "Kit (botón)" : "DM"}</Insignia>}
                  <span className="font-medium">@{e.username ?? "?"}</span>
                  <span className="text-xs text-slate-500">{fechaCorta(e.creado_en)}</span>
                  {e.intento > 1 && <span className="text-xs text-slate-500">intento {e.intento}</span>}
                  {e.error_tipo && <Insignia>{TIPOS_ERROR[e.error_tipo] ?? e.error_tipo}</Insignia>}
                  {e.respuesta_publica_estado !== "omitida" && (
                    <Insignia tono={e.respuesta_publica_estado === "enviada" ? "azul" : "ambar"}>
                      Pública: {e.respuesta_publica_estado}
                    </Insignia>
                  )}
                </div>
                <p className="text-sm text-slate-700">{recortar(e.mensaje, 140)}</p>
                {e.error && <p className="mt-1 break-words text-xs text-red-700">{e.error}</p>}
                {enCola && e.comentario?.proximo_intento && (
                  <p className="mt-1 text-xs text-amber-700">Próximo intento automático: {fechaCorta(e.comentario.proximo_intento)}</p>
                )}
                {e.respuesta_publica_error && <p className="mt-1 break-words text-xs text-amber-700">{e.respuesta_publica_error}</p>}
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <p className="min-w-0 flex-1 truncate text-xs text-slate-400">
                    {recortar(captions.get(e.media_id ?? ""), 60) || (e.media_id ? `Reel ${e.media_id}` : "")}
                    {e.comment_id ? ` · comentario ${e.comment_id}` : ""}
                  </p>
                  {conBoton.has(e.id) && (
                    <form action={reintentarEnvio}>
                      <input type="hidden" name="comment_id" value={e.comment_id!} />
                      <input type="hidden" name="volver" value={volver} />
                      <BotonEnviar
                        variante="secundario"
                        className="!px-2 !py-1 !text-xs"
                        pendiente="Reintentando…"
                        confirmar={
                          e.error_tipo === "incierto"
                            ? "Meta no respondió a este envío: puede que el DM SÍ haya llegado. Si lo reintentas y ya llegó, la persona podría recibirlo dos veces (o Meta lo rechazará). ¿Reintentar?"
                            : "¿Reintentar este DM ahora?"
                        }
                      >
                        Reintentar
                      </BotonEnviar>
                    </form>
                  )}
                </div>
              </Tarjeta>
            </li>
          );
        })}
      </ul>
    </>
  );
}
