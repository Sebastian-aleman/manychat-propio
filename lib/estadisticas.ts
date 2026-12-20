/**
 * Estadísticas por regla y por reel. Función pura: recibe las filas ya leídas de la base
 * (comentarios_procesados, envios_dm y clics del periodo) y devuelve totales, tablas y serie diaria.
 */

export interface FilaComentario {
  media_id: string | null;
  regla_id: number | null;
  resultado: string;
  creado_en: string;
}
export interface FilaEnvio {
  regla_id: number | null;
  media_id: string | null;
  estado: "enviado" | "error";
  respuesta_publica_estado: string | null;
  creado_en: string;
}
export interface FilaClic {
  regla_id: number | null;
  creado_en: string;
}

export interface Conteo {
  /** Comentarios que coincidieron con una regla. */
  detectados: number;
  /** DMs (private reply, kit o DM por regla) que salieron bien. */
  enviados: number;
  /** Intentos de envío que fallaron (cada reintento cuenta). */
  errores: number;
  respuestasPublicas: number;
  clics: number;
}

export interface Dia extends Conteo {
  dia: string; // AAAA-MM-DD en la zona horaria del panel
}

export interface Estadisticas {
  totales: Conteo;
  porRegla: Array<Conteo & { reglaId: number | null }>;
  porReel: Array<Omit<Conteo, "clics"> & { mediaId: string | null }>;
  dias: Dia[];
}

const vacio = (): Conteo => ({ detectados: 0, enviados: 0, errores: 0, respuestasPublicas: 0, clics: 0 });

/** Día calendario (AAAA-MM-DD) de una fecha en la zona dada. */
export function diaDe(fecha: string | Date, zona: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(fecha));
}

export function calcularEstadisticas(
  datos: { comentarios: FilaComentario[]; envios: FilaEnvio[]; clics: FilaClic[] },
  opciones: { desde: Date; hasta: Date; zona: string },
): Estadisticas {
  const totales = vacio();
  const reglas = new Map<number | null, Conteo>();
  const reels = new Map<string | null, Conteo>();
  const dias = new Map<string, Dia>();

  // Todos los días del periodo, aunque no haya datos (la gráfica no se salta días).
  const fin = diaDe(opciones.hasta, opciones.zona);
  for (let t = opciones.desde.getTime(); ; t += 86_400_000) {
    const d = diaDe(new Date(t), opciones.zona);
    if (!dias.has(d)) dias.set(d, { dia: d, ...vacio() });
    if (d >= fin || dias.size > 400) break;
  }

  const sumar = (campo: keyof Conteo, reglaId: number | null, mediaId: string | null | undefined, fecha: string) => {
    totales[campo]++;
    if (!reglas.has(reglaId)) reglas.set(reglaId, vacio());
    reglas.get(reglaId)![campo]++;
    if (mediaId !== undefined) {
      if (!reels.has(mediaId)) reels.set(mediaId, vacio());
      reels.get(mediaId)![campo]++;
    }
    const dia = dias.get(diaDe(fecha, opciones.zona));
    if (dia) dia[campo]++;
  };

  for (const c of datos.comentarios) {
    if (c.regla_id === null || c.resultado === "sin_coincidencia") continue;
    sumar("detectados", c.regla_id, c.media_id ?? null, c.creado_en);
  }
  for (const e of datos.envios) {
    sumar(e.estado === "enviado" ? "enviados" : "errores", e.regla_id, e.media_id ?? null, e.creado_en);
    if (e.respuesta_publica_estado === "enviada") sumar("respuestasPublicas", e.regla_id, e.media_id ?? null, e.creado_en);
  }
  // Los clics no saben de qué reel vienen (el link es de la regla): solo por regla.
  for (const k of datos.clics) sumar("clics", k.regla_id, undefined, k.creado_en);

  const orden = (a: Conteo, b: Conteo) => b.enviados - a.enviados || b.detectados - a.detectados;
  return {
    totales,
    porRegla: [...reglas].map(([reglaId, c]) => ({ reglaId, ...c })).sort(orden),
    porReel: [...reels]
      .map(([mediaId, c]) => ({ mediaId, ...c }))
      .sort(orden)
      .map(({ clics: _sinClics, ...r }) => r),
    dias: [...dias.values()].sort((a, b) => a.dia.localeCompare(b.dia)),
  };
}
