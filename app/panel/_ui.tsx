import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function Titulo({ children, accion }: { children: ReactNode; accion?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h1 className="text-xl font-semibold">{children}</h1>
      {accion}
    </div>
  );
}

export function Tarjeta({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>{children}</div>;
}

const TONOS = {
  gris: "bg-slate-100 text-slate-700",
  verde: "bg-emerald-100 text-emerald-800",
  rojo: "bg-red-100 text-red-800",
  ambar: "bg-amber-100 text-amber-800",
  azul: "bg-sky-100 text-sky-800",
} as const;

export function Insignia({ children, tono = "gris" }: { children: ReactNode; tono?: keyof typeof TONOS }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TONOS[tono]}`}>{children}</span>;
}

const BOTONES = {
  primario: "bg-slate-900 text-white hover:bg-slate-700",
  secundario: "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50",
  peligro: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
} as const;

export type VarianteBoton = keyof typeof BOTONES;

export function claseBoton(variante: VarianteBoton = "primario", className = "") {
  return `inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-wait disabled:opacity-60 ${BOTONES[variante]} ${className}`;
}

export function Boton({ variante = "primario", className = "", ...props }: ComponentProps<"button"> & { variante?: VarianteBoton }) {
  return <button className={claseBoton(variante, className)} {...props} />;
}

export function EnlaceBoton({ variante = "primario", className = "", ...props }: ComponentProps<typeof Link> & { variante?: VarianteBoton }) {
  return <Link className={claseBoton(variante, className)} {...props} />;
}

export function Campo({ etiqueta, ayuda, children }: { etiqueta: string; ayuda?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-medium">{etiqueta}</span>
      {children}
      {ayuda && <span className="text-xs text-slate-500">{ayuda}</span>}
    </label>
  );
}

export const claseInput =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-slate-900";

export function Aviso({ children, tono = "rojo" }: { children: ReactNode; tono?: "rojo" | "verde" | "ambar" }) {
  const c = { rojo: "bg-red-50 text-red-800", verde: "bg-emerald-50 text-emerald-800", ambar: "bg-amber-50 text-amber-800" }[tono];
  return <p className={`mb-4 whitespace-pre-line rounded-lg p-3 text-sm ${c}`}>{children}</p>;
}

/** Bloque gris animado mientras carga algo. */
export function Esqueleto({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulse rounded-md bg-slate-200 ${className}`} />;
}

export function Vacio({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{children}</p>;
}
