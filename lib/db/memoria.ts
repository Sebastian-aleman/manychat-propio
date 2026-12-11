import type { NuevoComentario, NuevoEnvio, Regla, Repositorio, ResultadoComentario, TokenGuardado } from "./tipos";

/** Repositorio en memoria: para tests y desarrollo sin Supabase. */
export class RepositorioMemoria implements Repositorio {
  reglas: Regla[] = [];
  comentarios = new Map<string, NuevoComentario & { resultado: ResultadoComentario; regla_id: number | null }>();
  envios: NuevoEnvio[] = [];
  token: TokenGuardado | null = null;

  constructor(reglas: Regla[] = []) {
    this.reglas = reglas;
  }

  async reglasActivas() {
    return this.reglas.filter((r) => r.activa).sort((a, b) => a.id - b.id);
  }

  async reclamarComentario(c: NuevoComentario) {
    if (this.comentarios.has(c.comment_id)) return false;
    this.comentarios.set(c.comment_id, { ...c, resultado: "pendiente", regla_id: null });
    return true;
  }

  async marcarComentario(commentId: string, resultado: ResultadoComentario, reglaId?: number | null) {
    const c = this.comentarios.get(commentId);
    if (!c) return;
    c.resultado = resultado;
    if (reglaId !== undefined) c.regla_id = reglaId;
  }

  async registrarEnvio(envio: NuevoEnvio) {
    this.envios.push(envio);
  }

  async obtenerToken() {
    return this.token;
  }

  async guardarToken(accessToken: string, expiraEn: Date | null) {
    this.token = {
      access_token: accessToken,
      expira_en: expiraEn ? expiraEn.toISOString() : null,
      actualizado_en: new Date().toISOString(),
    };
  }
}
