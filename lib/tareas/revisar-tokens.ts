import type { Contexto } from "@/lib/dependencias";

const DIA_MS = 24 * 60 * 60 * 1000;
/** Alerta si al token le quedan menos de estos días. */
export const AVISO_VENCE_DIAS = 10;

export interface ResultadoRevisionToken {
  cuenta: string;
  expira_en: string | null;
  dias_restantes: number | null;
}

/**
 * Con Unified Login no hay endpoint de renovación (refresh_access_token es de Instagram Login):
 * esta tarea solo revisa el vencimiento guardado en cuentas.token_expira y alerta si al token
 * le quedan menos de 10 días o ya venció. Para cambiarlo: generar otro y correr npm run cuenta:alta.
 */
export async function revisarTokens(ctx: Contexto): Promise<ResultadoRevisionToken[]> {
  const resultados: ResultadoRevisionToken[] = [];
  const ahora = ctx.ahora();

  for (const cuenta of await ctx.repo.listarCuentasActivas()) {
    const expira = cuenta.token_expira ? new Date(cuenta.token_expira) : null;
    const dias = expira ? (expira.getTime() - ahora.getTime()) / DIA_MS : null;
    resultados.push({ cuenta: cuenta.nombre, expira_en: cuenta.token_expira, dias_restantes: dias === null ? null : Math.floor(dias) });

    if (expira && dias !== null && dias < AVISO_VENCE_DIAS) {
      await ctx.alertar({
        tipo: "token_por_vencer",
        cuenta: cuenta.nombre,
        mensaje:
          dias <= 0
            ? `El token venció el ${expira.toISOString()}. Genera uno nuevo y corre npm run cuenta:alta.`
            : `Al token le quedan ${Math.floor(dias)} día(s) (vence ${expira.toISOString()}). Genera uno nuevo y corre npm run cuenta:alta.`,
      });
    }
  }
  return resultados;
}
