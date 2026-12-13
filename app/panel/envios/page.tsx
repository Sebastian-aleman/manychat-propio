import { requerirAdmin } from "@/lib/auth";
import { listarEnvios, reelsConEnvios } from "@/lib/db/panel";
import { contextoPanel, fechaCorta, mediaDeCuenta, recortar } from "@/lib/panel";
import { Boton, Insignia, Tarjeta, Titulo, Vacio, claseInput } from "../_ui";

export default async function Envios({ searchParams }: { searchParams: Promise<{ reel?: string; estado?: string }> }) {
  await requerirAdmin();
  const [{ db, actual }, { reel, estado }] = await Promise.all([contextoPanel(), searchParams]);
  if (!actual) return null;
  const [envios, reels, { media }] = await Promise.all([
    listarEnvios(db, actual.id, { mediaId: reel || undefined, estado: estado || undefined }),
    reelsConEnvios(db, actual.id),
    mediaDeCuenta(actual.id),
  ]);
  const captions = new Map(media.map((m) => [m.id, m.caption]));

  return (
    <>
      <Titulo>Envíos</Titulo>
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
        <Boton variante="secundario">Filtrar</Boton>
      </form>

      {envios.length === 0 && <Vacio>No hay envíos con esos filtros.</Vacio>}
      <ul className="flex flex-col gap-2">
        {envios.map((e) => (
          <li key={e.id}>
            <Tarjeta className="!p-3">
              <div className="mb-1 flex flex-wrap items-center gap-2 text-sm">
                <Insignia tono={e.estado === "enviado" ? "verde" : "rojo"}>{e.estado === "enviado" ? "Enviado" : "Error"}</Insignia>
                <span className="font-medium">@{e.username ?? "?"}</span>
                <span className="text-xs text-slate-500">{fechaCorta(e.creado_en)}</span>
                {e.respuesta_publica_estado !== "omitida" && (
                  <Insignia tono={e.respuesta_publica_estado === "enviada" ? "azul" : "ambar"}>
                    Pública: {e.respuesta_publica_estado}
                  </Insignia>
                )}
              </div>
              <p className="text-sm text-slate-700">{recortar(e.mensaje, 140)}</p>
              {e.error && <p className="mt-1 break-words text-xs text-red-700">{e.error}</p>}
              {e.respuesta_publica_error && <p className="mt-1 break-words text-xs text-amber-700">{e.respuesta_publica_error}</p>}
              <p className="mt-1 truncate text-xs text-slate-400">
                {recortar(captions.get(e.media_id ?? ""), 60) || (e.media_id ? `Reel ${e.media_id}` : "")} · comentario {e.comment_id}
              </p>
            </Tarjeta>
          </li>
        ))}
      </ul>
    </>
  );
}
