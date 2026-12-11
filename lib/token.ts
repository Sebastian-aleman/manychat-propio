import { descifrar } from "@/lib/cifrado";
import type { Cuenta } from "@/lib/db/tipos";

/** Token en claro de una cuenta (descifrado con ENCRYPTION_KEY). */
export function tokenDeCuenta(cuenta: Cuenta, clave: Buffer): string {
  if (!cuenta.token_cifrado) {
    throw new Error(`La cuenta ${cuenta.nombre} no tiene token: regístralo con npm run cuenta:alta`);
  }
  return descifrar(cuenta.token_cifrado, clave);
}
