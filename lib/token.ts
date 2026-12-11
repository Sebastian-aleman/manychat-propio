import { cifrar, descifrar } from "@/lib/cifrado";
import type { Cuenta, Repositorio } from "@/lib/db/tipos";
import type { ClienteInstagram } from "@/lib/instagram/tipos";

/** Token en claro de una cuenta (descifrado con ENCRYPTION_KEY). */
export function tokenDeCuenta(cuenta: Cuenta, clave: Buffer): string {
  if (!cuenta.token_cifrado) {
    throw new Error(`La cuenta ${cuenta.nombre} no tiene token: regístralo con npm run cuenta:alta`);
  }
  return descifrar(cuenta.token_cifrado, clave);
}

/**
 * Renueva el token long-lived (60 días) de una cuenta y lo guarda cifrado.
 * Meta exige que el token tenga al menos 24 h y no esté vencido.
 */
export async function renovarTokenCuenta(
  cuenta: Cuenta,
  deps: { repo: Repositorio; cliente: ClienteInstagram; clave: Buffer; ahora?: Date },
): Promise<{ expiraEn: Date | null }> {
  const ahora = deps.ahora ?? new Date();
  const actual = tokenDeCuenta(cuenta, deps.clave);
  const { accessToken, expiraEnSegundos } = await deps.cliente.refrescarToken(actual);
  const expiraEn = expiraEnSegundos ? new Date(ahora.getTime() + expiraEnSegundos * 1000) : null;
  await deps.repo.guardarTokenCuenta(cuenta.id, cifrar(accessToken, deps.clave), expiraEn);
  return { expiraEn };
}
