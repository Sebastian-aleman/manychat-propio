import type { Conversacion } from "@/lib/db/tipos";

export function nombreConversacion(c: Conversacion): string {
  return c.username ? `@${c.username}` : `Usuario ${c.ig_scoped_id}`;
}

/** Foto de perfil (URL del CDN de Instagram) o la inicial si no hay. */
export function Avatar({ c, tamano = 40 }: { c: Conversacion; tamano?: number }) {
  const inicial = (c.username ?? c.nombre ?? "?").slice(0, 1).toUpperCase();
  if (c.foto_url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={c.foto_url}
        alt=""
        width={tamano}
        height={tamano}
        loading="lazy"
        referrerPolicy="no-referrer"
        className="shrink-0 rounded-full bg-slate-200 object-cover"
        style={{ width: tamano, height: tamano }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold text-slate-600"
      style={{ width: tamano, height: tamano }}
    >
      {inicial}
    </span>
  );
}
