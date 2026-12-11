import type { Contexto } from "@/lib/dependencias";
import { describirError } from "@/lib/motor/procesar-comentario";
import { renovarTokenCuenta } from "@/lib/token";

export interface ResultadoRenovacion {
  cuenta: string;
  ok: boolean;
  expira_en?: string | null;
  error?: string;
}

/** Renueva el token de cada cuenta activa. Un fallo en una cuenta no frena a las demás. */
export async function renovarTokens(ctx: Contexto): Promise<ResultadoRenovacion[]> {
  const resultados: ResultadoRenovacion[] = [];
  for (const cuenta of await ctx.repo.listarCuentasActivas()) {
    try {
      const { expiraEn } = await renovarTokenCuenta(cuenta, {
        repo: ctx.repo,
        cliente: ctx.crearCliente(cuenta),
        clave: ctx.clave,
        ahora: ctx.ahora(),
      });
      resultados.push({ cuenta: cuenta.nombre, ok: true, expira_en: expiraEn?.toISOString() ?? null });
    } catch (error) {
      console.error(`[token] no se pudo renovar ${cuenta.nombre}`, describirError(error));
      resultados.push({ cuenta: cuenta.nombre, ok: false, error: describirError(error) });
    }
  }
  return resultados;
}
