import Link from "next/link";
import { requerirAdmin } from "@/lib/auth";
import { contextoPanel } from "@/lib/panel";
import { elegirCuenta } from "./acciones";
import { NavPanel, SelectorCuenta } from "./_cliente";

export const dynamic = "force-dynamic";

const SECCIONES = [
  { href: "/panel/reglas", nombre: "Reglas" },
  { href: "/panel/envios", nombre: "Envíos" },
  { href: "/panel/conversaciones", nombre: "Conversaciones" },
  { href: "/panel/contactos", nombre: "Contactos" },
  { href: "/panel/estadisticas", nombre: "Estadísticas" },
  { href: "/panel/cuentas", nombre: "Cuentas" },
];

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const { email } = await requerirAdmin();
  const { cuentas, actual } = await contextoPanel();

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Link href="/panel/reglas" className="font-semibold">
            ManyChat propio
          </Link>
          <div className="flex items-center gap-3">
            {cuentas.length > 1 && actual && (
              <SelectorCuenta accion={elegirCuenta} cuentas={cuentas.map((c) => ({ id: c.id, nombre: c.nombre }))} actual={actual.id} />
            )}
            {cuentas.length === 1 && actual && <span className="text-sm text-slate-600">{actual.nombre}</span>}
            <form action="/auth/salir" method="post">
              <button className="text-sm text-slate-500 hover:text-slate-900" title={email}>
                Salir
              </button>
            </form>
          </div>
        </div>
        <NavPanel secciones={SECCIONES} />
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6">
        {actual ? (
          children
        ) : (
          <div className="flex flex-col items-start gap-3 text-slate-600">
            <p>Todavía no hay cuentas.</p>
            <a href="/api/meta/conectar" className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700">
              Conectar con Facebook
            </a>
            <p className="text-xs">
              O da de alta la tuya con <code>npm run cuenta:alta</code> (ver README).
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
