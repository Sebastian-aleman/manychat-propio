import { enviarEnlace } from "./acciones";

const ERRORES: Record<string, string> = {
  config: "Falta configuración del servidor (SUPABASE_ANON_KEY, APP_URL o ADMIN_EMAIL).",
  envio: "No se pudo enviar el enlace. Intenta de nuevo en un momento.",
  enlace: "El enlace no es válido o ya expiró. Pide uno nuevo.",
  acceso: "Ese correo no tiene acceso al panel.",
};

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { enviado, error } = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4">
      <h1 className="mb-1 text-2xl font-semibold">Panel</h1>
      <p className="mb-6 text-sm text-slate-600">Te mandamos un enlace de acceso a tu correo.</p>

      {enviado && (
        <p className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
          Si el correo tiene acceso, te llegará un enlace. Ábrelo en este mismo navegador.
        </p>
      )}
      {error && ERRORES[error] && (
        <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{ERRORES[error]}</p>
      )}

      <form action={enviarEnlace} className="flex flex-col gap-3">
        <label className="text-sm font-medium" htmlFor="email">
          Correo
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-slate-900"
        />
        <button className="rounded-lg bg-slate-900 px-4 py-2 font-medium text-white hover:bg-slate-700">
          Enviar enlace
        </button>
      </form>
    </main>
  );
}
