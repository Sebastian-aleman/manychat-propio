import type { Conversacion, Mensaje, NuevoMensaje, CambiosConversacion, EstadoMensaje, Cuenta, NuevoComentario, NuevoEnvio, Regla, Repositorio, ResultadoComentario } from "./tipos";

export interface ComentarioMemoria extends NuevoComentario {
  resultado: ResultadoComentario;
  regla_id: number | null;
  intentos: number;
  creado_en: Date;
  actualizado_en: Date;
}

/** Repositorio en memoria: para tests y desarrollo sin Supabase. */
export class RepositorioMemoria implements Repositorio {
  cuentas: Cuenta[] = [];
  reglas: Regla[] = [];
  comentarios = new Map<string, ComentarioMemoria>();
  envios: (NuevoEnvio & { creado_en: Date })[] = [];
  conversaciones: Conversacion[] = [];
  mensajes: Mensaje[] = [];
  /** Reloj usado para creado_en/actualizado_en (los tests lo pueden fijar). */
  reloj: () => Date = () => new Date();

  constructor(datos: { cuentas?: Cuenta[]; reglas?: Regla[] } = {}) {
    this.cuentas = datos.cuentas ?? [];
    this.reglas = datos.reglas ?? [];
  }

  // --- cuentas ---
  async obtenerCuentaPorIgId(igUserId: string) {
    return this.cuentas.find((c) => c.ig_user_id === igUserId) ?? null;
  }

  async obtenerCuentaPorId(id: number) {
    return this.cuentas.find((c) => c.id === id) ?? null;
  }

  async listarCuentasActivas() {
    return this.cuentas.filter((c) => c.activa);
  }

  async guardarTokenCuenta(cuentaId: number, tokenCifrado: string, expiraEn: Date | null) {
    const c = this.cuentas.find((x) => x.id === cuentaId);
    if (!c) return;
    c.token_cifrado = tokenCifrado;
    c.token_expira = expiraEn ? expiraEn.toISOString() : null;
    c.token_actualizado_en = this.reloj().toISOString();
  }

  // --- comment to DM ---
  async reglasActivas(cuentaId: number) {
    return this.reglas.filter((r) => r.activa && r.cuenta_id === cuentaId).sort((a, b) => a.id - b.id);
  }

  async reclamarComentario(c: NuevoComentario) {
    if (this.comentarios.has(c.comment_id)) return false;
    const ahora = this.reloj();
    this.comentarios.set(c.comment_id, {
      ...c,
      resultado: "pendiente",
      regla_id: null,
      intentos: 0,
      creado_en: ahora,
      actualizado_en: ahora,
    });
    return true;
  }

  async marcarComentario(commentId: string, resultado: ResultadoComentario, reglaId?: number | null) {
    const c = this.comentarios.get(commentId);
    if (!c) return;
    c.resultado = resultado;
    c.actualizado_en = this.reloj();
    if (reglaId !== undefined) c.regla_id = reglaId;
  }

  async registrarEnvio(envio: NuevoEnvio) {
    this.envios.push({ ...envio, creado_en: this.reloj() });
  }

  // --- cron de pendientes ---
  async comentariosPendientes(antesDe: Date) {
    return [...this.comentarios.values()]
      .filter((c) => c.resultado === "pendiente" && c.actualizado_en < antesDe)
      .map((c) => ({
        ...c,
        creado_en: c.creado_en.toISOString(),
        actualizado_en: c.actualizado_en.toISOString(),
      }));
  }

  async reclamarPendiente(commentId: string, antesDe: Date, intentosVistos: number) {
    const c = this.comentarios.get(commentId);
    if (!c || c.resultado !== "pendiente" || c.intentos !== intentosVistos || !(c.actualizado_en < antesDe)) {
      return false;
    }
    c.intentos += 1;
    c.actualizado_en = this.reloj();
    return true;
  }

  async existeEnvioExitoso(commentId: string) {
    return this.envios.some((e) => e.comment_id === commentId && e.estado === "enviado");
  }

  // --- chatbot ---
  async obtenerOCrearConversacion(cuentaId: number, igScopedId: string) {
    let c = this.conversaciones.find((x) => x.cuenta_id === cuentaId && x.ig_scoped_id === igScopedId);
    if (!c) {
      c = {
        id: this.conversaciones.length + 1,
        cuenta_id: cuentaId,
        ig_scoped_id: igScopedId,
        username: null,
        ultimo_mensaje_usuario: null,
        ultimo_mensaje_texto: null,
        ultimo_mensaje_en: null,
        bot_pausado_hasta: null,
        bot_activo: true,
      };
      this.conversaciones.push(c);
    }
    return { ...c };
  }

  async obtenerConversacion(id: number) {
    const c = this.conversaciones.find((x) => x.id === id);
    return c ? { ...c } : null;
  }

  async actualizarConversacion(id: number, cambios: CambiosConversacion) {
    const c = this.conversaciones.find((x) => x.id === id);
    if (c) Object.assign(c, cambios);
  }

  async insertarMensaje(m: NuevoMensaje) {
    if (m.mid && this.mensajes.some((x) => x.mid === m.mid)) return null;
    const id = this.mensajes.length + 1;
    this.mensajes.push({ error: null, ...m, id, creado_en: this.reloj().toISOString() });
    return id;
  }

  async actualizarMensaje(id: number, cambios: { estado?: EstadoMensaje; error?: string | null; mid?: string | null }) {
    const m = this.mensajes.find((x) => x.id === id);
    if (m) Object.assign(m, cambios);
  }

  async historial(conversacionId: number, limite: number, excluirId?: number) {
    return this.mensajes
      .filter((m) => m.conversacion_id === conversacionId && m.id !== excluirId)
      .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id)
      .slice(-limite);
  }

  async esEnvioDeLaApp(cuentaId: number, eco: { mid: string; texto: string | null; desde: Date }) {
    const desde = eco.desde.toISOString();
    return (
      this.mensajes.some((m) => m.cuenta_id === cuentaId && m.mid === eco.mid && m.origen !== "manual") ||
      this.envios.some((e) => e.cuenta_id === cuentaId && e.message_id === eco.mid) ||
      (eco.texto !== null &&
        (this.mensajes.some(
          (m) =>
            m.cuenta_id === cuentaId &&
            m.direccion === "saliente" &&
            m.origen === "bot" &&
            m.texto === eco.texto &&
            m.creado_en >= desde,
        ) ||
          this.envios.some((e) => e.cuenta_id === cuentaId && e.mensaje === eco.texto && e.creado_en.toISOString() >= desde)))
    );
  }
}
