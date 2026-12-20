import Link from "next/link";
import { requerirAdmin } from "@/lib/auth";
import type { Disparador } from "@/lib/db/tipos";
import { listarReglas } from "@/lib/db/panel";
import { urlBasePublica } from "@/lib/config";
import { DISPARADORES } from "@/lib/formulario-regla";
import { clavesDe } from "@/lib/motor/reglas";
import { contextoPanel } from "@/lib/panel";
import { simular } from "@/lib/simulador";
import { Boton, Campo, Tarjeta, Titulo, claseInput } from "../../_ui";

type Parametros = { texto?: string; reel?: string; usuario?: string; disparador?: string };

/**
 * Modo prueba: simula un comentario, DM o historia contra las reglas activas de la cuenta y muestra
 * qué se mandaría. No llama a Instagram ni guarda nada (es un formulario GET).
 */
export default async function ProbarReglas({ searchParams }: { searchParams: Promise<Parametros> }) {
  await requerirAdmin();
  const [{ db, actual }, p] = await Promise.all([contextoPanel(), searchParams]);
  if (!actual) return null;
  const reglas = await listarReglas(db, actual.id);
  const reels = [...new Set(reglas.map((r) => r.reel_id?.trim()).filter((r): r is string => Boolean(r)))];
  const disparador = (DISPARADORES.find((d) => d.valor === p.disparador)?.valor ?? "comentario") as Disparador;
  const enviado = p.texto !== undefined;
  const resultado = enviado
    ? simular(reglas, { disparador, texto: p.texto ?? "", mediaId: p.reel || null, username: p.usuario ?? "" }, urlBasePublica())
    : null;

  return (
    <>
      <Titulo>Modo prueba</Titulo>
      <p className="mb-4 text-sm text-slate-600">
        Escribe un comentario o mensaje de ejemplo y mira qué regla respondería y qué DM saldría. No se publica ni se manda nada en
        Instagram.
      </p>
      <form method="get" className="mb-6 flex flex-col gap-4">
        <Campo etiqueta="¿Qué pasa?">
          <select name="disparador" defaultValue={disparador} className={claseInput}>
            {DISPARADORES.map((d) => (
              <option key={d.valor} value={d.valor}>
                {d.nombre}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Texto del comentario o mensaje" ayuda="Para una mención en historia puede ir vacío.">
          <input name="texto" defaultValue={p.texto ?? ""} className={claseInput} placeholder="¡Quiero la GUIAAA! 🙏" />
        </Campo>
        <Campo etiqueta="Reel (solo comentarios)">
          <select name="reel" defaultValue={p.reel ?? ""} className={claseInput}>
            <option value="">Otro reel (solo aplican las reglas globales)</option>
            {reels.map((r) => (
              <option key={r} value={r}>
                Reel {r}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="@usuario de ejemplo">
          <input name="usuario" defaultValue={p.usuario ?? ""} className={claseInput} placeholder="usuario_prueba" />
        </Campo>
        <div>
          <Boton type="submit">Simular</Boton>
        </div>
      </form>

      {resultado && (
        <Tarjeta className="flex flex-col gap-3">
          {resultado.regla ? (
            <p className="text-sm">
              Responde la regla{" "}
              <Link href={`/panel/reglas/${resultado.regla.id}`} className="font-medium underline">
                “{clavesDe(resultado.regla).join(", ")}” (#{resultado.regla.id})
              </Link>
              {resultado.regla.reel_id ? ` del reel ${resultado.regla.reel_id}` : " (global)"}.
            </p>
          ) : (
            <p className="text-sm font-medium">Sin respuesta.</p>
          )}
          {resultado.boton && (
            <Mensaje titulo="1. Mensaje con botón">
              {resultado.boton.texto}
              <span className="mt-2 block rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-center font-medium text-blue-600">
                {resultado.boton.boton}
              </span>
            </Mensaje>
          )}
          {resultado.kit !== null && <Mensaje titulo={resultado.boton ? "2. Al tocar el botón" : "DM"}>{resultado.kit}</Mensaje>}
          {resultado.respuestasPublicas.length > 0 && (
            <div className="text-sm">
              <span className="font-medium">Respuesta pública</span>
              <ul className="mt-1 list-disc pl-5 text-slate-700">
                {resultado.respuestasPublicas.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ul>
            </div>
          )}
          <ul className="flex flex-col gap-1 border-t border-slate-200 pt-3 text-xs text-slate-600">
            {resultado.notas.map((n, i) => (
              <li key={i}>• {n}</li>
            ))}
          </ul>
        </Tarjeta>
      )}
    </>
  );
}

function Mensaje({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-slate-500">{titulo}</span>
      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-bl-sm bg-slate-100 px-3 py-2 text-sm">{children}</div>
    </div>
  );
}
