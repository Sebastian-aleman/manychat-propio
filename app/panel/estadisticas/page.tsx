import Link from "next/link";
import { Suspense } from "react";
import { requerirAdmin } from "@/lib/auth";
import { opcional } from "@/lib/config";
import { datosEstadisticas, listarReglas } from "@/lib/db/panel";
import { type Conteo, calcularEstadisticas } from "@/lib/estadisticas";
import { clavesDe } from "@/lib/motor/reglas";
import { contextoPanel } from "@/lib/panel";
import { DescripcionReel } from "../reglas/reels";
import { Aviso, Tarjeta, Titulo, Vacio } from "../_ui";
import { GraficaDias } from "./grafica";

const RANGOS = [7, 30, 90] as const;

export default async function Estadisticas({ searchParams }: { searchParams: Promise<{ dias?: string }> }) {
  await requerirAdmin();
  const [{ db, actual }, p] = await Promise.all([contextoPanel(), searchParams]);
  if (!actual) return null;
  const rango = RANGOS.find((r) => String(r) === p.dias) ?? 30;
  const hasta = new Date();
  const desde = new Date(hasta.getTime() - (rango - 1) * 86_400_000);
  desde.setUTCHours(0, 0, 0, 0);

  const [datos, reglas] = await Promise.all([datosEstadisticas(db, actual.id, desde), listarReglas(db, actual.id)]);
  const est = calcularEstadisticas(datos, { desde, hasta, zona: opcional("ZONA_HORARIA") ?? "UTC" });
  const nombreRegla = (id: number | null) => {
    const r = reglas.find((x) => x.id === id);
    return r ? clavesDe(r).join(", ") : id === null ? "Sin regla" : `Regla #${id} (borrada)`;
  };
  const t = est.totales;
  const tasa = t.detectados ? Math.round((t.enviados / t.detectados) * 100) : null;

  return (
    <>
      <Titulo
        accion={
          <nav className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-sm" aria-label="Periodo">
            {RANGOS.map((r) => (
              <Link
                key={r}
                href={`/panel/estadisticas?dias=${r}`}
                aria-current={r === rango ? "page" : undefined}
                className={`rounded-md px-3 py-1 ${r === rango ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
              >
                {r} días
              </Link>
            ))}
          </nav>
        }
      >
        Estadísticas
      </Titulo>
      {datos.recortado && <Aviso tono="ambar">Hay muchos datos en este periodo: las cifras pueden estar incompletas. Elige un periodo más corto.</Aviso>}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Cifra nombre="Comentarios detectados" valor={t.detectados} />
        <Cifra nombre="DMs enviados" valor={t.enviados} nota={tasa !== null ? `${tasa}% de los detectados` : undefined} />
        <Cifra nombre="Errores" valor={t.errores} nota="intentos fallidos" />
        <Cifra nombre="Respuestas públicas" valor={t.respuestasPublicas} />
        <Cifra nombre="Clics" valor={t.clics} nota="en links /r" />
      </div>

      <Tarjeta className="mb-6">
        <GraficaDias dias={est.dias} />
      </Tarjeta>

      <h2 className="mb-2 font-semibold">Por regla</h2>
      {est.porRegla.length === 0 ? (
        <Vacio>Sin actividad en este periodo.</Vacio>
      ) : (
        <Tabla
          primera="Regla"
          filas={est.porRegla.map((f) => ({
            clave: String(f.reglaId),
            nombre: f.reglaId ? <Link href={`/panel/envios?regla=${f.reglaId}`} className="underline-offset-2 hover:underline">{nombreRegla(f.reglaId)}</Link> : nombreRegla(null),
            conteo: f,
          }))}
          conClics
        />
      )}

      <h2 className="mb-2 mt-6 font-semibold">Por reel</h2>
      {est.porReel.length === 0 ? (
        <Vacio>Sin actividad en este periodo.</Vacio>
      ) : (
        <Tabla
          primera="Reel"
          filas={est.porReel.map((f) => ({
            clave: String(f.mediaId),
            nombre: f.mediaId ? (
              <Suspense fallback={`Reel ${f.mediaId}`}>
                <DescripcionReel cuentaId={actual.id} reelId={f.mediaId} />
              </Suspense>
            ) : (
              "DM / historia"
            ),
            conteo: { ...f, clics: 0 },
          }))}
        />
      )}
      <p className="mt-3 text-xs text-slate-500">
        Los clics solo se cuentan por regla (el link /r es de la regla, no del reel). Los robots que abren links para hacer la vista previa no
        cuentan.
      </p>
    </>
  );
}

function Cifra({ nombre, valor, nota }: { nombre: string; valor: number; nota?: string }) {
  return (
    <Tarjeta className="!p-3">
      <div className="text-xs text-slate-500">{nombre}</div>
      <div className="text-2xl font-semibold tabular-nums">{valor.toLocaleString("es")}</div>
      {nota && <div className="text-[11px] text-slate-500">{nota}</div>}
    </Tarjeta>
  );
}

function Tabla({ primera, filas, conClics = false }: { primera: string; filas: Array<{ clave: string; nombre: React.ReactNode; conteo: Conteo }>; conClics?: boolean }) {
  const max = Math.max(1, ...filas.map((f) => f.conteo.enviados));
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200 text-left text-xs text-slate-500">
          <tr>
            <th className="px-3 py-2 font-medium">{primera}</th>
            <th className="px-3 py-2 text-right font-medium">Detectados</th>
            <th className="px-3 py-2 font-medium">DMs enviados</th>
            <th className="px-3 py-2 text-right font-medium">Errores</th>
            <th className="px-3 py-2 text-right font-medium">Resp. públicas</th>
            {conClics && <th className="px-3 py-2 text-right font-medium">Clics</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 tabular-nums">
          {filas.map((f) => (
            <tr key={f.clave}>
              <td className="max-w-56 truncate px-3 py-2">{f.nombre}</td>
              <td className="px-3 py-2 text-right">{f.conteo.detectados}</td>
              <td className="px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="w-8 text-right">{f.conteo.enviados}</span>
                  <span className="h-2 rounded-r bg-[#257de0]" style={{ width: `${(f.conteo.enviados / max) * 6}rem` }} />
                </div>
              </td>
              <td className={`px-3 py-2 text-right ${f.conteo.errores ? "text-red-700" : ""}`}>{f.conteo.errores}</td>
              <td className="px-3 py-2 text-right">{f.conteo.respuestasPublicas}</td>
              {conClics && <td className="px-3 py-2 text-right">{f.conteo.clics}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
