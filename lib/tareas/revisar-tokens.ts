import type { Contexto } from "@/lib/dependencias";

const DIA_MS = 24 * 60 * 60 * 1000;
/** Alerta si al token le quedan menos de estos días. */
export const AVISO_VENCE_DIAS = 10;

export type EstadoToken = "sin_caducidad" | "vigente" | "por_vencer" | "vencido";

export interface ResultadoRevisionToken {
  cuenta: string;
  estado: EstadoToken;
  expira_en: string | null;
  dias_restantes: number | null;
}

/** Estado de un token según cuentas.token_expira. null = sin caducidad (SUAT). */
export function estadoToken(tokenExpira: string | null, ahora: Date): { estado: EstadoToken; dias: number | null } {
  if (!tokenExpira) return { estado: "sin_caducidad", dias: null };
  const dias = (new Date(tokenExpira).getTime() - ahora.getTime()) / DIA_MS;
  if (dias <= 0) return { estado: "vencido", dias };
  if (dias < AVISO_VENCE_DIAS) return { estado: "por_vencer", dias };
  return { estado: "vigente", dias };
}

/**
 * Con Unified Login no hay endpoint de renovación (refresh_access_token es de Instagram Login)
 * y el token SUAT no caduca. Esta tarea solo revisa cuentas.token_expira:
 *  - null (sin caducidad): se salta, sin alerta;
 *  - con fecha: alerta token_por_vencer si le quedan menos de 10 días o ya venció.
 * Para cambiar un token: generar otro y correr npm run cuenta:alta.
 */
export async function revisarTokens(ctx: Contexto): Promise<ResultadoRevisionToken[]> {
  const resultados: ResultadoRevisionToken[] = [];
  const ahora = ctx.ahora();

  for (const cuenta of await ctx.repo.listarCuentasActivas()) {
    const { estado, dias } = estadoToken(cuenta.token_expira, ahora);
    resultados.push({
      cuenta: cuenta.nombre,
      estado,
      expira_en: cuenta.token_expira,
      dias_restantes: dias === null ? null : Math.floor(dias),
    });
    if (estado !== "por_vencer" && estado !== "vencido") continue;

    await ctx.alertar({
      tipo: "token_por_vencer",
      cuenta: cuenta.nombre,
      mensaje:
        estado === "vencido"
          ? `El token venció el ${cuenta.token_expira}. Genera uno nuevo y corre npm run cuenta:alta.`
          : `Al token le quedan ${Math.floor(dias!)} día(s) (vence ${cuenta.token_expira}). Genera uno nuevo y corre npm run cuenta:alta.`,
    });
  }
  return resultados;
}

/** Texto e insignia del estado del token para el panel de Cuentas. */
export function textoEstadoToken(
  tieneToken: boolean,
  tokenExpira: string | null,
  ahora: Date,
): { texto: string; tono: "verde" | "ambar" | "rojo" } {
  if (!tieneToken) return { texto: "Sin token", tono: "rojo" };
  const { estado, dias } = estadoToken(tokenExpira, ahora);
  switch (estado) {
    case "sin_caducidad":
      return { texto: "No caduca", tono: "verde" };
    case "vencido":
      return { texto: "Vencido", tono: "rojo" };
    case "por_vencer":
      return { texto: `Vence en ${Math.floor(dias!)} día(s)`, tono: "ambar" };
    default:
      return { texto: `Vigente (${Math.floor(dias!)} días)`, tono: "verde" };
  }
}
