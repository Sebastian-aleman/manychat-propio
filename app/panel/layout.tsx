import Link from "next/link";
import { requerirAdmin } from "@/lib/auth";
import { contextoPanel } from "@/lib/panel";
import { elegirCuenta } from "./acciones";
import { Boton, claseInput } from "./_ui";

export const dynamic = "force-dynamic";

const SECCIONES = [
  { href: "/panel/reglas", nombre: "Reglas" },
  { href: "/panel/envios", nombre: "Envíos" },
  { href: "/panel/conversaciones", nombre: "Conversaciones" },
  { href: "/panel/cuentas", nombre: "Cuentas" },
];

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const { email } = await requerirAdmin();
  const { cuentas, actual } = await contextoPanel();

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Link href="/panel" className="font-semibold">
            ManyChat propio
          </Link>
          <div className="flex items-center gap-2">
            {cuentas.length > 1 && actual && (
              <form action={elegirCuenta} className="flex items-center gap-1">
                <input type="hidden" name="volver" value="/panel" />
                <select name="cuenta" defaultValue={actual.id} className={`${claseInput} !w-auto !py-1 text-sm`} aria-label="Cuenta">
                  {cuentas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
                <Boton variante="secundario" className="!py-1">
                  Cambiar
                </Boton>
              </form>
            )}
            {cuentas.length === 1 && actual && <span className="text-sm text-slate-600">{actual.nombre}</span>}
            <form action="/auth/salir" method="post">
              <button className="text-sm text-slate-500 hover:text-slate-900" title={email}>
                Salir
              </button>
            </form>
          </div>
        </div>
        <nav className="mx-auto flex max-w-4xl gap-1 overflow-x-auto px-4 pb-2">
          {SECCIONES.map((s) => (
            <Link key={s.href} href={s.href} className="whitespace-nowrap rounded-lg px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-100">
              {s.nombre}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6">
        {actual ? children : <p className="text-slate-600">No hay cuentas. Da de alta la tuya con <code>npm run cuenta:alta</code>.</p>}
      </main>
    </div>
  );
}
