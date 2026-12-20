"use client";

import { useState } from "react";
import type { Dia } from "@/lib/estadisticas";

const ALTO = 160;
const COLOR = "#257de0";

function fechaCorta(dia: string) {
  const [, m, d] = dia.split("-");
  return `${Number(d)}/${Number(m)}`;
}

/** Escala "bonita" para el eje: 1, 2, 5 × 10^n por encima del máximo. */
function tope(max: number) {
  if (max <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 5, 10].map((f) => f * p).find((v) => v >= max) ?? max;
}

/**
 * Barras de DMs enviados por día. Al pasar el mouse (o tocar) un día se ve el detalle:
 * comentarios detectados, DMs, errores, respuestas públicas y clics.
 */
export function GraficaDias({ dias }: { dias: Dia[] }) {
  const [activo, setActivo] = useState<number | null>(null);
  const maximo = tope(Math.max(0, ...dias.map((d) => d.enviados)));
  const n = dias.length || 1;
  const etiquetaCada = Math.ceil(n / 8);
  const sel = activo !== null ? dias[activo] : null;

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex items-baseline justify-between text-sm">
        <span className="font-medium">DMs enviados por día</span>
        <span className="text-xs text-slate-500">Pasa el mouse por un día para ver el detalle</span>
      </figcaption>
      <div className="relative" onMouseLeave={() => setActivo(null)}>
        <div className="flex gap-2">
          <div className="flex w-8 flex-col justify-between text-right text-[11px] tabular-nums text-slate-500" style={{ height: ALTO }}>
            <span>{maximo}</span>
            <span>{maximo / 2}</span>
            <span>0</span>
          </div>
          <div className="relative flex-1" style={{ height: ALTO }}>
            {[0, 0.5, 1].map((f) => (
              <div key={f} className="absolute inset-x-0 border-t border-slate-200" style={{ top: `${f * 100}%` }} />
            ))}
            <div className="absolute inset-0 flex items-end">
              {dias.map((d, i) => (
                <button
                  key={d.dia}
                  type="button"
                  aria-label={`${fechaCorta(d.dia)}: ${d.enviados} DMs enviados`}
                  onMouseEnter={() => setActivo(i)}
                  onFocus={() => setActivo(i)}
                  onClick={() => setActivo(i)}
                  className="group flex h-full flex-1 items-end justify-center px-px"
                >
                  <span
                    className="block w-full max-w-6 rounded-t"
                    style={{
                      height: d.enviados ? `max(2px, ${(d.enviados / maximo) * 100}%)` : 0,
                      background: COLOR,
                      opacity: activo === null || activo === i ? 1 : 0.45,
                    }}
                  />
                </button>
              ))}
            </div>
            {sel && (
              <div
                className="pointer-events-none absolute top-0 z-10 w-52 rounded-lg border border-slate-200 bg-white p-2 text-xs shadow-md"
                style={{ left: `${((activo! + 0.5) / n) * 100}%`, transform: activo! > n / 2 ? "translateX(calc(-100% - 8px))" : "translateX(8px)" }}
              >
                <div className="mb-1 font-medium">{sel.dia}</div>
                <Fila nombre="DMs enviados" valor={sel.enviados} color={COLOR} />
                <Fila nombre="Comentarios detectados" valor={sel.detectados} />
                <Fila nombre="Errores" valor={sel.errores} />
                <Fila nombre="Respuestas públicas" valor={sel.respuestasPublicas} />
                <Fila nombre="Clics" valor={sel.clics} />
              </div>
            )}
          </div>
        </div>
        <div className="ml-10 mt-1 flex text-[11px] text-slate-500">
          {dias.map((d, i) => (
            <span key={d.dia} className="flex-1 text-center">
              {i % etiquetaCada === 0 ? fechaCorta(d.dia) : ""}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

function Fila({ nombre, valor, color }: { nombre: string; valor: number; color?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 text-slate-600">
      <span className="flex items-center gap-1">
        {color && <span className="inline-block h-2 w-2 rounded-sm" style={{ background: color }} />}
        {nombre}
      </span>
      <span className="font-medium tabular-nums text-slate-900">{valor}</span>
    </div>
  );
}
