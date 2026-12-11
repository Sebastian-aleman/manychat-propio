import type { Contexto } from "@/lib/dependencias";
import { describirError } from "@/lib/motor/procesar-comentario";
import { renovarTokenCuenta } from "@/lib/token";

const DIA_MS = 24 * 60 * 60 * 1000;
/** Se renueva si el token tiene al menos esta antigüedad (Meta exige ≥ 24 h). */
export const RENOVAR_CADA_DIAS = 7;
/** Alerta si al token le quedan menos de estos días. */
export const AVISO_VENCE_DIAS = 10;

export interface ResultadoRenovacion {
  cuenta: string;
  renovado: boolean;
  ok: boolean;
  expira_en: string | null;
  error?: string;
}

/**
 * Corre a diario. Para cada cuenta activa:
 *  - renueva el token si tiene ≥ 7 días (o no se sabe cuándo se actualizó);
 *  - alerta si la renovación falla;
 *  - alerta si al token (renovado o no) le quedan menos de 10 días.
 * Un fallo en una cuenta no frena a las demás.
 */
export async function renovarTokens(ctx: Contexto): Promise<ResultadoRenovacion[]> {
  const resultados: ResultadoRenovacion[] = [];
  const ahora = ctx.ahora();

  for (const cuenta of await ctx.repo.listarCuentasActivas()) {
    let expira = cuenta.token_expira ? new Date(cuenta.token_expira) : null;
    const actualizado = cuenta.token_actualizado_en ? new Date(cuenta.token_actualizado_en) : null;
    const toca = !actualizado || ahora.getTime() - actualizado.getTime() >= RENOVAR_CADA_DIAS * DIA_MS;
    const r: ResultadoRenovacion = { cuenta: cuenta.nombre, renovado: false, ok: true, expira_en: cuenta.token_expira };

    if (toca) {
      try {
        const { expiraEn } = await renovarTokenCuenta(cuenta, {
          repo: ctx.repo,
          cliente: ctx.crearCliente(cuenta),
          clave: ctx.clave,
          ahora,
        });
        expira = expiraEn;
        r.renovado = true;
        r.expira_en = expiraEn?.toISOString() ?? null;
      } catch (error) {
        r.ok = false;
        r.error = describirError(error);
        await ctx.alertar({
          tipo: "token_renovacion_fallida",
          cuenta: cuenta.nombre,
          mensaje: `No se pudo renovar el token: ${r.error}`,
        });
      }
    }

    if (expira) {
      const dias = (expira.getTime() - ahora.getTime()) / DIA_MS;
      if (dias < AVISO_VENCE_DIAS) {
        await ctx.alertar({
          tipo: "token_por_vencer",
          cuenta: cuenta.nombre,
          mensaje:
            dias <= 0
              ? `El token venció el ${expira.toISOString()}. Genera uno nuevo y corre npm run cuenta:alta.`
              : `Al token le quedan ${Math.floor(dias)} día(s) (vence ${expira.toISOString()}).`,
        });
      }
    }
    resultados.push(r);
  }
  return resultados;
}
