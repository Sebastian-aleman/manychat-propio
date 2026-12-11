import type { Repositorio } from "@/lib/db/tipos";
import type { ClienteInstagram } from "@/lib/instagram/tipos";

/** Token vigente: el de config_token y, si no hay, el de IG_ACCESS_TOKEN. */
export async function tokenVigente(repo: Repositorio, tokenEntorno?: string): Promise<string> {
  const guardado = await repo.obtenerToken();
  const token = guardado?.access_token ?? tokenEntorno;
  if (!token) throw new Error("No hay access token: guarda uno en config_token o define IG_ACCESS_TOKEN");
  return token;
}

/**
 * Renueva el token long-lived (60 días) y lo guarda en config_token.
 * Meta exige que el token tenga al menos 24 h y no esté vencido.
 */
export async function renovarToken(
  repo: Repositorio,
  cliente: ClienteInstagram,
  tokenEntorno?: string,
  ahora: Date = new Date(),
): Promise<{ expiraEn: Date | null }> {
  const actual = await tokenVigente(repo, tokenEntorno);
  const { accessToken, expiraEnSegundos } = await cliente.refrescarToken(actual);
  const expiraEn = expiraEnSegundos ? new Date(ahora.getTime() + expiraEnSegundos * 1000) : null;
  await repo.guardarToken(accessToken, expiraEn);
  return { expiraEn };
}
