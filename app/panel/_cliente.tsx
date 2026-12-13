"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { claseBoton, claseInput, type VarianteBoton } from "./_ui";

/**
 * Botón de envío de un <form action={serverAction}>. Mientras la acción corre se desactiva y
 * muestra `pendiente`, así no hay doble clic ni sensación de que "no pasó nada".
 * Con `confirmar`, pide confirmación antes de enviar. Ese botón queda desactivado hasta que carga el
 * JavaScript: si no, un clic temprano enviaría el formulario sin preguntar (p. ej. eliminar).
 */
export function BotonEnviar({
  children,
  pendiente,
  confirmar,
  variante = "primario",
  className = "",
  ...props
}: Omit<ComponentProps<"button">, "type"> & { pendiente?: ReactNode; confirmar?: string; variante?: VarianteBoton }) {
  const { pending } = useFormStatus();
  const [listo, setListo] = useState(false);
  useEffect(() => setListo(true), []);
  return (
    <button
      {...props}
      type="submit"
      disabled={pending || props.disabled || (Boolean(confirmar) && !listo)}
      aria-busy={pending}
      className={claseBoton(variante, className)}
      onClick={(e) => {
        if (confirmar && !window.confirm(confirmar)) e.preventDefault();
        props.onClick?.(e);
      }}
    >
      {pending && <Girando />}
      {pending ? (pendiente ?? children) : children}
    </button>
  );
}

function Girando() {
  return <span aria-hidden className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" />;
}

/** Pestañas del panel con la sección actual marcada. */
export function NavPanel({ secciones }: { secciones: Array<{ href: string; nombre: string }> }) {
  const ruta = usePathname();
  return (
    <nav className="mx-auto flex max-w-4xl gap-1 overflow-x-auto px-4 pb-2" aria-label="Secciones">
      {secciones.map((s) => {
        const activa = ruta === s.href || ruta.startsWith(`${s.href}/`);
        return (
          <Link
            key={s.href}
            href={s.href}
            aria-current={activa ? "page" : undefined}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors ${
              activa ? "bg-slate-900 font-medium text-white" : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            {s.nombre}
          </Link>
        );
      })}
    </nav>
  );
}

/** Selector de cuenta que cambia al elegir (sin botón extra). */
export function SelectorCuenta({
  accion,
  cuentas,
  actual,
}: {
  accion: (formData: FormData) => Promise<void>;
  cuentas: Array<{ id: number; nombre: string }>;
  actual: number;
}) {
  return (
    <form action={accion}>
      <input type="hidden" name="volver" value="/panel" />
      <select
        name="cuenta"
        defaultValue={actual}
        aria-label="Cuenta"
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm outline-none focus:border-slate-900"
      >
        {cuentas.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nombre}
          </option>
        ))}
      </select>
    </form>
  );
}

/**
 * Archivo de la regla: muestra el actual, permite reemplazarlo o quitarlo, y avisa antes de enviar
 * si el archivo nuevo es muy grande o de un tipo no permitido (el servidor lo vuelve a validar).
 */
export function CampoArchivo({
  actual,
  aceptar,
  maxBytes,
}: {
  actual: { nombre: string; tamano: string; url: string } | null;
  aceptar: string;
  maxBytes: number;
}) {
  const [error, setError] = useState<string | null>(null);
  const [quitar, setQuitar] = useState(false);
  const permitidas = aceptar.split(",");

  return (
    <div className="flex flex-col gap-2">
      {actual && (
        <div className={`flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-3 text-sm ${quitar ? "opacity-50" : ""}`}>
          <span aria-hidden>📎</span>
          <a href={actual.url} target="_blank" rel="noreferrer" className={`min-w-0 break-all font-medium underline ${quitar ? "line-through" : ""}`}>
            {actual.nombre}
          </a>
          {actual.tamano && <span className="text-xs text-slate-500">{actual.tamano}</span>}
          <label className="ml-auto flex items-center gap-1.5 text-xs text-red-700">
            <input type="checkbox" name="quitar_archivo" checked={quitar} onChange={(e) => setQuitar(e.target.checked)} className="h-4 w-4" />
            Quitar archivo
          </label>
        </div>
      )}
      <input
        type="file"
        name="archivo"
        accept={aceptar}
        aria-invalid={Boolean(error)}
        className={`${claseInput} file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-sm file:font-medium`}
        onChange={(e) => {
          const input = e.currentTarget;
          const f = input.files?.[0];
          let msg = "";
          if (f) {
            const ext = `.${f.name.split(".").pop()?.toLowerCase() ?? ""}`;
            if (!permitidas.includes(ext)) msg = "Tipo de archivo no permitido.";
            else if (f.size > maxBytes) msg = `Pesa ${(f.size / 1024 / 1024).toFixed(1)} MB; el máximo es ${maxBytes / 1024 / 1024} MB.`;
          }
          input.setCustomValidity(msg);
          setError(msg || null);
          if (f && !msg) setQuitar(false);
        }}
      />
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
