import { describe, expect, it } from "vitest";
import { buscarRegla } from "@/lib/motor/reglas";
import {
  type ReglaComparable,
  erroresPlantilla,
  revisarChoques,
  revisarContenido,
  soloAvisos,
  soloErrores,
} from "@/lib/validar-regla";
import { regla } from "./fixtures/payloads";

describe("erroresPlantilla", () => {
  it("acepta solo {username}, {link} y {archivo}", () => {
    expect(erroresPlantilla("Hola {username}, aquí está: {link} y {archivo}")).toEqual([]);
  });
  it.each([
    ["Te dejo el [link del PDF]", "corchetes"],
    ["Hola [nombre", "corchetes"],
    ["Hola {nombre}", "no es una variable"],
    ["Hola {Username}", "no es una variable"],
    ["Hola {username", "suelta"],
    ["Hola username}", "suelta"],
  ])("%j → error (%s)", (texto, fragmento) => {
    const errores = erroresPlantilla(texto);
    expect(errores.length).toBeGreaterThan(0);
    expect(errores.join(" ")).toContain(fragmento);
  });
});

describe("revisarContenido", () => {
  const base = { mensaje: "Aquí tienes", respuesta_publica: null, link: null, tieneArchivo: false };
  it("avisa si no hay link, archivo ni variables", () => {
    const p = revisarContenido(base);
    expect(soloErrores(p)).toEqual([]);
    expect(soloAvisos(p)).toHaveLength(1);
  });
  it.each([
    [{ link: "https://x.y" }],
    [{ tieneArchivo: true }],
    [{ mensaje: "Hola {username}" }],
  ])("sin aviso si hay link, archivo o variables (%j)", (extra) => {
    expect(revisarContenido({ ...base, ...extra })).toEqual([]);
  });
  it("{link} sin link y {archivo} sin archivo son error", () => {
    expect(soloErrores(revisarContenido({ ...base, mensaje: "Toma {link}" }))).toHaveLength(1);
    expect(soloErrores(revisarContenido({ ...base, mensaje: "Toma {archivo}" }))).toHaveLength(1);
  });
  it("revisa también la respuesta pública", () => {
    const p = revisarContenido({ ...base, link: "https://x.y", respuesta_publica: "Listo [nombre]" });
    expect(soloErrores(p).map((e) => e.campo)).toEqual(["respuesta_publica"]);
  });
});

describe("revisarChoques", () => {
  const r = (o: Partial<ReglaComparable>): ReglaComparable => ({ id: 1, palabra_clave: "guia", reel_id: null, activa: true, ...o });

  it("dos globales activas con la misma palabra (sin acentos/mayúsculas) es error", () => {
    const p = revisarChoques(r({ id: null, palabra_clave: "GUÍA" }), [r({ id: 1 })]);
    expect(soloErrores(p)).toHaveLength(1);
  });
  it("dos del mismo reel con la misma palabra es error", () => {
    expect(soloErrores(revisarChoques(r({ id: 2, reel_id: "10" }), [r({ id: 1, reel_id: "10" })]))).toHaveLength(1);
  });
  it("misma palabra en reels distintos no choca", () => {
    expect(revisarChoques(r({ id: 2, reel_id: "10" }), [r({ id: 1, reel_id: "20" })])).toEqual([]);
  });
  it("reel contra global: aviso de que gana la del reel", () => {
    const p = revisarChoques(r({ id: 2, reel_id: "10" }), [r({ id: 1 })]);
    expect(soloErrores(p)).toEqual([]);
    expect(soloAvisos(p)[0].texto).toContain("gana esta");
    const inversa = revisarChoques(r({ id: 1 }), [r({ id: 2, reel_id: "10" })]);
    expect(soloAvisos(inversa)[0].texto).toContain("en ese reel gana la del reel");
  });
  it("las apagadas no chocan, ni la regla consigo misma", () => {
    expect(revisarChoques(r({ id: 2 }), [r({ id: 1, activa: false })])).toEqual([]);
    expect(revisarChoques(r({ id: 2, activa: false }), [r({ id: 1 })])).toEqual([]);
    expect(revisarChoques(r({ id: 1 }), [r({ id: 1 })])).toEqual([]);
  });
  it("compara todos los sinónimos de las dos reglas", () => {
    const p = revisarChoques(r({ id: null, palabra_clave: "pie", palabras_clave: ["pie", "pay"] }), [
      r({ id: 1, palabra_clave: "receta", palabras_clave: ["receta", "PAAY"] }),
    ]);
    expect(soloErrores(p)[0].texto).toContain('"pay"');
  });
  it("una palabra dentro de otra: aviso con la que gana", () => {
    const p = revisarChoques(r({ id: null, palabra_clave: "guia gratis" }), [r({ id: 1, palabra_clave: "guia" })]);
    expect(soloErrores(p)).toEqual([]);
    expect(soloAvisos(p)[0].texto).toContain('Ganaría "guia" (#1)');
  });
});

describe("filtro por reel en el motor", () => {
  const delReel = regla({ id: 1, reel_id: "reel-1" });
  it("una regla de un reel no se dispara en otro reel", () => {
    expect(buscarRegla([delReel], "guia", "reel-2")).toBeNull();
  });
  it("ni en comentarios sin media_id", () => {
    expect(buscarRegla([delReel], "guia", null)).toBeNull();
  });
  it("sí en su reel, aunque el ID guardado traiga espacios", () => {
    expect(buscarRegla([delReel], "guia", "reel-1")?.id).toBe(1);
    expect(buscarRegla([regla({ id: 2, reel_id: " reel-1 " })], "guia", "reel-1")?.id).toBe(2);
  });
  it("una global aplica en cualquier reel y sin media_id", () => {
    const global = regla({ id: 3, reel_id: "" });
    expect(buscarRegla([global], "guia", "reel-9")?.id).toBe(3);
    expect(buscarRegla([global], "guia", null)?.id).toBe(3);
  });
  it("una regla de reel apagada no se dispara y deja pasar a la global", () => {
    const apagada = regla({ id: 1, reel_id: "reel-1", activa: false });
    expect(buscarRegla([apagada, regla({ id: 5 })], "guia", "reel-1")?.id).toBe(5);
  });
});
