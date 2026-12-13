import { describe, expect, it, vi } from "vitest";
import {
  ACEPTAR_ARCHIVOS,
  MAX_BYTES_ARCHIVO,
  SIN_ARCHIVO,
  cambiosDeArchivo,
  descargaPorToken,
  formatoTamano,
  nombreSeguro,
  nombreVisible,
  validarArchivo,
  type AlmacenArchivos,
} from "@/lib/archivos";
import { armarMensajeDm, LIMITE_TEXTO_DM } from "@/lib/motor/plantilla";
import { extraerComentarios } from "@/lib/instagram/webhook";
import { procesarComentarios } from "@/lib/motor/procesar-comentario";
import { contextoPrueba } from "./fixtures/contexto";
import { payloadComentarios, regla } from "./fixtures/payloads";

const TOKEN = "0f8fad5b-d9cb-469f-a165-70867728950e";

function archivo(name: string, size = 1000) {
  return { name, size, arrayBuffer: async () => new ArrayBuffer(size) };
}

function almacenMemoria() {
  const objetos = new Map<string, { bytes: number; tipo: string }>();
  const almacen: AlmacenArchivos = {
    subir: vi.fn(async (ruta: string, contenido: ArrayBuffer, tipo: string) => void objetos.set(ruta, { bytes: contenido.byteLength, tipo })),
    borrar: vi.fn(async (rutas: string[]) => rutas.forEach((r) => objetos.delete(r))),
    urlFirmada: vi.fn(async (ruta: string, nombre: string) => `https://storage.test/${ruta}?download=${encodeURIComponent(nombre)}`),
  };
  return { almacen, objetos };
}

describe("validación de archivos", () => {
  it("acepta PDF, Excel, CSV, Word y PowerPoint hasta 4 MB", () => {
    for (const n of ["guia.pdf", "precios.XLSX", "lista.xls", "datos.csv", "contrato.docx", "deck.pptx"]) {
      expect(validarArchivo(archivo(n))).toMatchObject({ tipo: expect.any(String) });
    }
    expect(validarArchivo(archivo("guia.pdf"))).toEqual({ tipo: "application/pdf" });
    expect(validarArchivo(archivo("p.xlsx"))).toEqual({ tipo: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    expect(validarArchivo(archivo("max.pdf", MAX_BYTES_ARCHIVO))).toMatchObject({ tipo: "application/pdf" });
    expect(ACEPTAR_ARCHIVOS).toContain(".pdf");
    expect(ACEPTAR_ARCHIVOS).toContain(".xlsx");
  });

  it("rechaza tipos peligrosos o desconocidos, vacíos y de más de 4 MB", () => {
    for (const n of ["virus.exe", "script.js", "pagina.html", "sin-extension", "foto.svg"]) {
      expect(validarArchivo(archivo(n))).toMatch(/no permitido/);
    }
    expect(validarArchivo(archivo("vacio.pdf", 0))).toMatch(/vacío/);
    expect(validarArchivo(archivo("grande.pdf", MAX_BYTES_ARCHIVO + 1))).toMatch(/máximo es 4 MB/);
  });

  it("nombres seguros para el bucket y visibles para la descarga", () => {
    expect(nombreSeguro("Guía de Precios 2027 (final).PDF")).toBe("Guia-de-Precios-2027-final.pdf");
    expect(nombreSeguro("C:\\Users\\yo\\..\\secreto.xlsx")).toBe("secreto.xlsx");
    expect(nombreSeguro("../../etc/passwd.pdf")).toBe("passwd.pdf");
    expect(nombreSeguro("¿¿??.pdf")).toBe("archivo.pdf");
    expect(nombreVisible("C:\\fakepath\\Guía de Precios.pdf")).toBe("Guía de Precios.pdf");
    expect(formatoTamano(2_500_000)).toBe("2.4 MB");
    expect(formatoTamano(1536)).toBe("2 KB");
  });
});

describe("cambiosDeArchivo (guardar regla)", () => {
  it("archivo nuevo: lo sube en <cuenta>/<token>/<nombre> y devuelve las columnas; el anterior se borra después", async () => {
    const { almacen, objetos } = almacenMemoria();
    const r = await cambiosDeArchivo({
      cuentaId: 3,
      anterior: { archivo_ruta: "3/viejo/vieja.pdf" },
      archivo: archivo("Guía 2027.pdf", 2048),
      quitar: false,
      almacen,
      nuevoToken: () => TOKEN,
    });
    if (typeof r === "string") throw new Error(r);
    expect(r.datos).toEqual({
      archivo_ruta: `3/${TOKEN}/Guia-2027.pdf`,
      archivo_nombre: "Guía 2027.pdf",
      archivo_tipo: "application/pdf",
      archivo_tamano: 2048,
      archivo_token: TOKEN,
    });
    expect(objetos.get(`3/${TOKEN}/Guia-2027.pdf`)).toEqual({ bytes: 2048, tipo: "application/pdf" });
    expect(r.borrarDespues).toBe("3/viejo/vieja.pdf");
    expect(almacen.borrar).not.toHaveBeenCalled(); // el viejo no se borra hasta guardar la regla

    await r.deshacer(); // si guardar la regla falla
    expect(objetos.size).toBe(0);
  });

  it("archivo inválido: devuelve el error y no sube nada", async () => {
    const { almacen } = almacenMemoria();
    const r = await cambiosDeArchivo({ cuentaId: 3, anterior: null, archivo: archivo("x.exe"), quitar: false, almacen });
    expect(r).toMatch(/no permitido/);
    expect(almacen.subir).not.toHaveBeenCalled();
  });

  it("si falla la subida, devuelve el error", async () => {
    const { almacen } = almacenMemoria();
    vi.mocked(almacen.subir).mockRejectedValueOnce(new Error("No se pudo subir el archivo: Bucket not found"));
    expect(await cambiosDeArchivo({ cuentaId: 3, anterior: null, archivo: archivo("a.pdf"), quitar: false, almacen })).toMatch(/Bucket not found/);
  });

  it("quitar: limpia las columnas y borra el anterior después", async () => {
    const { almacen } = almacenMemoria();
    const r = await cambiosDeArchivo({ cuentaId: 3, anterior: { archivo_ruta: "3/t/a.pdf" }, archivo: null, quitar: true, almacen });
    expect(r).toMatchObject({ datos: SIN_ARCHIVO, borrarDespues: "3/t/a.pdf" });
  });

  it("sin archivo nuevo ni quitar (o input vacío): no toca nada", async () => {
    const { almacen } = almacenMemoria();
    for (const a of [null, archivo("", 0)]) {
      const r = await cambiosDeArchivo({ cuentaId: 3, anterior: { archivo_ruta: "3/t/a.pdf" }, archivo: a, quitar: false, almacen });
      expect(r).toMatchObject({ datos: {}, borrarDespues: null });
    }
    expect(almacen.subir).not.toHaveBeenCalled();
  });
});

describe("descarga /archivo/<token>", () => {
  function dbCon(fila: unknown, error: { message: string } | null = null) {
    const filtros: unknown[][] = [];
    const cadena = {
      select: () => cadena,
      eq: (c: string, v: unknown) => (filtros.push([c, v]), cadena),
      maybeSingle: async () => ({ data: fila, error }),
    };
    return { db: { from: () => cadena } as never, filtros };
  }

  it("token válido → URL firmada con el nombre original para la descarga", async () => {
    const { almacen } = almacenMemoria();
    const { db, filtros } = dbCon({ archivo_ruta: `3/${TOKEN}/guia.pdf`, archivo_nombre: "Guía.pdf" });
    expect(await descargaPorToken(db, almacen, TOKEN)).toBe(`https://storage.test/3/${TOKEN}/guia.pdf?download=Gu%C3%ADa.pdf`);
    expect(filtros).toEqual([["archivo_token", TOKEN]]);
  });

  it("token inexistente o con formato inválido → null (404), sin consultar la base si no es UUID", async () => {
    const { almacen } = almacenMemoria();
    expect(await descargaPorToken(dbCon(null).db, almacen, TOKEN)).toBeNull();
    const { db, filtros } = dbCon({ archivo_ruta: "x" });
    expect(await descargaPorToken(db, almacen, "../../otro")).toBeNull();
    expect(filtros).toEqual([]);
  });
});

describe("mensaje del DM con archivo", () => {
  const base = { link: null, archivo_token: TOKEN, archivo_nombre: "Guía.pdf" };

  it("sin {archivo} en la plantilla: agrega el link al final", () => {
    const r = armarMensajeDm({ ...base, mensaje: "¡Hola {username}! Aquí está tu guía." }, "ana", "https://app.test");
    expect(r).toEqual({ texto: `¡Hola ana! Aquí está tu guía.\n\n📎 Guía.pdf: https://app.test/archivo/${TOKEN}`, archivoSinLink: false });
  });

  it("con {archivo}: el link va donde está la variable", () => {
    const r = armarMensajeDm({ ...base, mensaje: "Descárgala aquí: {archivo} ¡Éxito!" }, "ana", "https://app.test/");
    expect(r.texto).toBe(`Descárgala aquí: https://app.test/archivo/${TOKEN} ¡Éxito!`);
  });

  it("sin archivo: igual que antes; {archivo} queda vacío", () => {
    expect(armarMensajeDm({ mensaje: "Hola {username} {archivo}", link: null }, "ana", "https://app.test").texto).toBe("Hola ana");
  });

  it("sin URL pública: sale sin link y lo marca", () => {
    expect(armarMensajeDm({ ...base, mensaje: "Hola" }, "ana", null)).toEqual({ texto: "Hola", archivoSinLink: true });
  });

  it("nunca pasa de 1000 caracteres y el link no se corta", () => {
    for (const mensaje of ["x".repeat(1000), `${"y".repeat(995)}{archivo}`]) {
      const r = armarMensajeDm({ ...base, mensaje }, "ana", "https://app.test");
      expect(r.texto.length).toBeLessThanOrEqual(LIMITE_TEXTO_DM);
      expect(r.texto.endsWith(`https://app.test/archivo/${TOKEN}`)).toBe(true);
    }
  });
});

describe("comment to DM con archivo (motor)", () => {
  it("la private reply lleva el link de descarga del archivo de la regla", async () => {
    const p = contextoPrueba({ reglas: [regla({ mensaje: "Toma tu guía, {username}", archivo_token: TOKEN, archivo_nombre: "Guía.pdf" })] });
    const cliente = p.clienteDe(1);
    await procesarComentarios(extraerComentarios(payloadComentarios()), {
      repo: p.repo,
      cliente,
      cuenta: p.repo.cuentas[0],
      alertar: p.ctx.alertar,
      ahora: () => new Date(),
      urlBase: p.ctx.urlBase,
    });
    expect(cliente.enviarPrivateReply).toHaveBeenCalledWith(
      expect.objectContaining({ texto: `Toma tu guía, ana.lopez\n\n📎 Guía.pdf: https://app.test/archivo/${TOKEN}` }),
    );
    expect(p.repo.envios[0]).toMatchObject({ estado: "enviado", mensaje: expect.stringContaining(`/archivo/${TOKEN}`) });
    expect(p.alertas).toEqual([]);
  });

  it("sin APP_URL: manda el DM sin el link y alerta", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const p = contextoPrueba({ reglas: [regla({ mensaje: "Toma tu guía", archivo_token: TOKEN, archivo_nombre: "Guía.pdf" })] });
    const cliente = p.clienteDe(1);
    await procesarComentarios(extraerComentarios(payloadComentarios()), {
      repo: p.repo,
      cliente,
      cuenta: p.repo.cuentas[0],
      alertar: p.ctx.alertar,
      ahora: () => new Date(),
      urlBase: null,
    });
    expect(cliente.enviarPrivateReply).toHaveBeenCalledWith(expect.objectContaining({ texto: "Toma tu guía" }));
    expect(p.alertas).toEqual([expect.objectContaining({ tipo: "envio_fallido", mensaje: expect.stringContaining("APP_URL") })]);
  });
});

describe("urlBasePublica", () => {
  it("APP_URL o, si falta, el dominio de producción de Vercel", async () => {
    const { urlBasePublica } = await import("@/lib/config");
    vi.stubEnv("APP_URL", "https://mi-app.test/");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "otro.vercel.app");
    expect(urlBasePublica()).toBe("https://mi-app.test");
    vi.stubEnv("APP_URL", "");
    expect(urlBasePublica()).toBe("https://otro.vercel.app");
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    expect(urlBasePublica()).toBeNull();
    vi.unstubAllEnvs();
  });
});
