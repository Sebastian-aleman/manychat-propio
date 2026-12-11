import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-4">
      <h1 className="text-2xl font-semibold">ManyChat propio</h1>
      <p className="text-slate-600">
        Servicio activo. El webhook vive en <code className="rounded bg-slate-200 px-1">/api/webhook/instagram</code>.
      </p>
      <Link href="/panel" className="w-fit rounded-lg bg-slate-900 px-4 py-2 text-white hover:bg-slate-700">
        Ir al panel
      </Link>
    </main>
  );
}
