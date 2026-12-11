import { cronSecret } from "@/lib/config";

/** Vercel Cron manda "Authorization: Bearer $CRON_SECRET". Sin CRON_SECRET, nadie entra. */
export function cronAutorizado(req: Request): boolean {
  const secreto = cronSecret();
  return Boolean(secreto) && req.headers.get("authorization") === `Bearer ${secreto}`;
}
