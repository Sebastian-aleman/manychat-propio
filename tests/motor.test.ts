import { describe, expect, it } from "vitest";
import { contienePalabraClave, normalizar } from "@/lib/motor/normalizar";
import { llenarPlantilla } from "@/lib/motor/plantilla";
import { buscarRegla } from "@/lib/motor/reglas";
import { extraerComentarios } from "@/lib/instagram/webhook";
import { payloadComentarios, regla } from "./fixtures/payloads";

describe("normalizar", () => {
  it.each([
    ["¡Quiero la GUÍA!! 🔥", "quiero la guia"],
    ["  INFORMACIÓN   por favor ", "informacion por favor"],
    ["Ñandú, café y pingüino", "nandu cafe y pinguino"],
    ["link\npls", "link pls"],
    ["🔥🔥", ""],
  ])("%j → %j", (entrada, esperado) => {
    expect(normalizar(entrada)).toBe(esperado);
  });
});

describe("contienePalabraClave", () => {
  it("ignora mayúsculas y acentos en ambos lados", () => {
    expect(contienePalabraClave("Mándame la GUIA", "guía")).toBe(true);
  });
  it("acepta frases de varias palabras", () => {
    expect(contienePalabraClave("hola, quiero el CURSO GRATIS ya", "curso gratis")).toBe(true);
  });
  it("no coincide con parte de otra palabra", () => {
    expect(contienePalabraClave("información", "info")).toBe(false);
  });
  it("palabra clave vacía nunca coincide", () => {
    expect(contienePalabraClave("lo que sea", "🔥")).toBe(false);
  });
});

describe("llenarPlantilla", () => {
  it("reemplaza {username} y {link} todas las veces", () => {
    expect(llenarPlantilla("{username}: {link} ({username})", { username: "ana", link: "https://x.y" })).toBe(
      "ana: https://x.y (ana)",
    );
  });
  it("variables ausentes quedan vacías", () => {
    expect(llenarPlantilla("Hola {username} {link}", {})).toBe("Hola");
  });
});

describe("buscarRegla", () => {
  it("prioriza la regla específica del reel sobre la global", () => {
    const global = regla({ id: 1, reel_id: null });
    const especifica = regla({ id: 2, reel_id: "reel-1" });
    expect(buscarRegla([global, especifica], "guia", "reel-1")?.id).toBe(2);
    expect(buscarRegla([global, especifica], "guia", "reel-2")?.id).toBe(1);
  });
  it("entre iguales gana la de id menor", () => {
    expect(buscarRegla([regla({ id: 5 }), regla({ id: 3 })], "guia", null)?.id).toBe(3);
  });
});

describe("extraerComentarios", () => {
  it("parsea el payload de ejemplo de Meta", () => {
    const [e] = extraerComentarios(payloadComentarios(undefined, 1765440000));
    expect(e).toMatchObject({
      commentId: "17860000000000001",
      texto: "Quiero la GUÍA 🔥",
      autorId: "990000000000001",
      username: "ana.lopez",
      mediaProductType: "REELS",
    });
    expect(e.fecha?.toISOString()).toBe("2025-12-11T08:00:00.000Z");
  });
  it("acepta entry.time en milisegundos", () => {
    const [e] = extraerComentarios(payloadComentarios(undefined, 1765440000000));
    expect(e.fecha?.toISOString()).toBe("2025-12-11T08:00:00.000Z");
  });
  it("ignora objetos que no son instagram", () => {
    expect(extraerComentarios({ object: "page", entry: [] })).toEqual([]);
  });
});
