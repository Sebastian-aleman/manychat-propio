import { describe, expect, it } from "vitest";
import { esAdmin } from "@/lib/auth";
import { leerRegla } from "@/lib/formulario-regla";

describe("acceso al panel", () => {
  it("solo ADMIN_EMAIL, sin distinguir mayúsculas ni espacios", () => {
    expect(esAdmin("Yo@Ejemplo.com ", "yo@ejemplo.com")).toBe(true);
    expect(esAdmin("otro@ejemplo.com", "yo@ejemplo.com")).toBe(false);
  });
  it("sin ADMIN_EMAIL configurado nadie entra", () => {
    expect(esAdmin("yo@ejemplo.com", undefined)).toBe(false);
    expect(esAdmin(undefined, "yo@ejemplo.com")).toBe(false);
  });
});

function form(campos: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
}

describe("formulario de regla", () => {
  it("regla global", () => {
    expect(leerRegla(form({ palabra_clave: " guia ", mensaje: "Hola {username}", reel_id: "global", activa: "on" }))).toEqual({
      palabra_clave: "guia",
      palabras_clave: ["guia"],
      mensaje: "Hola {username}",
      link: null,
      respuesta_publica: null,
      respuestas_publicas: [],
      no_repetir: false,
      reel_id: null,
      activa: true,
      disparadores: ["comentario"],
      con_boton: false,
      boton_mensaje: null,
      boton_texto: null,
      pedir_seguir: false,
      codigo: null,
    });
  });
  it("sinónimos separados por coma y variantes de respuesta pública por línea", () => {
    const r = leerRegla(
      form({ palabra_clave: "Pie, pay ,PIE, receta", mensaje: "x", respuesta_publica: "¡Listo!\n\n Revisa tu DM \n¡Listo!", no_repetir: "on" }),
    );
    expect(r).toMatchObject({
      palabra_clave: "Pie",
      palabras_clave: ["Pie", "pay", "receta"],
      respuesta_publica: "¡Listo!",
      respuestas_publicas: ["¡Listo!", "Revisa tu DM"],
      no_repetir: true,
    });
  });
  it("reel elegido de la lista, o el ID pegado a mano (que tiene prioridad)", () => {
    expect(leerRegla(form({ palabra_clave: "a", mensaje: "b", reel_id: "178" }))).toMatchObject({ reel_id: "178", activa: false });
    expect(leerRegla(form({ palabra_clave: "a", mensaje: "b", reel_id: "178", reel_id_manual: "999" }))).toMatchObject({ reel_id: "999" });
  });
  it.each([
    [{ mensaje: "b" }, /palabra clave/],
    [{ palabra_clave: "a" }, /mensaje/],
    [{ palabra_clave: "a", mensaje: "b", link: "ejemplo.com" }, /http/],
    [{ palabra_clave: "a", mensaje: "x".repeat(1001) }, /1000/],
  ])("rechaza %j", (campos, error) => {
    expect(leerRegla(form(campos as Record<string, string>))).toMatch(error);
  });
});
