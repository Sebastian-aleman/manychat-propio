import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks de Next y de las dependencias del panel -----------------------------
class Redireccion extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redireccion(url);
  },
}));
vi.mock("next/cache", () => ({ updateTag: vi.fn(), unstable_cache: (fn: () => unknown) => fn }));

let claims: { data: { claims: { email?: string } } | null; error: Error | null };
vi.mock("@/lib/supabase/servidor", () => ({
  clienteAuth: async () => ({ auth: { getClaims: async () => claims } }),
}));

const borrarRegla = vi.fn(async () => {});
const obtenerRegla = vi.fn(async (): Promise<{ archivo_ruta: string | null } | null> => ({ archivo_ruta: "3/tok/guia.pdf" }));
vi.mock("@/lib/db/panel", async (original) => ({ ...(await original<typeof import("@/lib/db/panel")>()), borrarRegla, obtenerRegla }));

const borrados: string[][] = [];
vi.mock("@/lib/archivos", async (original) => ({
  ...(await original<typeof import("@/lib/archivos")>()),
  almacenSupabase: () => ({
    subir: async () => {},
    borrar: async (rutas: string[]) => void borrados.push(rutas),
    urlFirmada: async () => "https://firmada.test",
  }),
}));

const dbFalsa = { soy: "db" };
vi.mock("@/lib/panel", () => ({
  contextoPanel: async () => ({ db: dbFalsa, cuentas: [], actual: { id: 3 } }),
  tagMedia: (id: number) => `media-cuenta-${id}`,
}));

const { requerirAdmin } = await import("@/lib/auth");
const { eliminarRegla, actualizarReels } = await import("@/app/panel/reglas/acciones");
const { updateTag } = await import("next/cache");

function form(datos: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(datos)) f.set(k, v);
  return f;
}

async function destinoDe(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof Redireccion) return e.url;
    throw e;
  }
  throw new Error("no redirigió");
}

beforeEach(() => {
  vi.stubEnv("ADMIN_EMAIL", "admin@ejemplo.test");
  claims = { data: { claims: { email: "admin@ejemplo.test" } }, error: null };
  borrarRegla.mockClear();
  borrados.length = 0;
  vi.mocked(updateTag).mockClear();
});

describe("requerirAdmin (getClaims)", () => {
  it("deja pasar al admin con un JWT válido", async () => {
    await expect(requerirAdmin()).resolves.toEqual({ email: "admin@ejemplo.test" });
  });

  it("otro correo, JWT inválido o sin sesión → /login", async () => {
    claims = { data: { claims: { email: "otro@ejemplo.test" } }, error: null };
    expect(await destinoDe(requerirAdmin())).toBe("/login");
    claims = { data: null, error: new Error("invalid JWT") };
    expect(await destinoDe(requerirAdmin())).toBe("/login");
    claims = { data: { claims: {} }, error: null };
    expect(await destinoDe(requerirAdmin())).toBe("/login");
  });
});

describe("eliminar regla", () => {
  it("borra la regla de la cuenta actual y vuelve a la lista con aviso", async () => {
    expect(await destinoDe(eliminarRegla(form({ id: "5" })))).toBe("/panel/reglas?ok=eliminada");
    expect(borrarRegla).toHaveBeenCalledWith(dbFalsa, 3, 5);
    expect(obtenerRegla).toHaveBeenCalledWith(dbFalsa, 3, 5);
    expect(borrados).toEqual([["3/tok/guia.pdf"]]); // también borra su archivo del bucket
  });

  it("una regla sin archivo se borra sin tocar el bucket", async () => {
    obtenerRegla.mockResolvedValueOnce({ archivo_ruta: null });
    await destinoDe(eliminarRegla(form({ id: "6" })));
    expect(borrarRegla).toHaveBeenCalledWith(dbFalsa, 3, 6);
    expect(borrados).toEqual([]);
  });

  it("sin sesión de admin no borra nada", async () => {
    claims = { data: { claims: { email: "intruso@ejemplo.test" } }, error: null };
    expect(await destinoDe(eliminarRegla(form({ id: "5" })))).toBe("/login");
    expect(borrarRegla).not.toHaveBeenCalled();
    expect(borrados).toEqual([]);
  });

  it("con un id inválido no borra nada", async () => {
    for (const id of ["", "abc", "-1", "1.5"]) await destinoDe(eliminarRegla(form({ id })));
    expect(borrarRegla).not.toHaveBeenCalled();
  });
});

describe("actualizar reels", () => {
  it("invalida la caché de reels de la cuenta actual", async () => {
    expect(await destinoDe(actualizarReels())).toBe("/panel/reglas");
    expect(updateTag).toHaveBeenCalledWith("media-cuenta-3");
  });
});

describe("borrarRegla (consulta)", () => {
  it("DELETE en reglas filtrado por cuenta_id e id", async () => {
    const { borrarRegla: real } = await vi.importActual<typeof import("@/lib/db/panel")>("@/lib/db/panel");
    const llamadas: unknown[][] = [];
    const cadena = {
      delete: () => (llamadas.push(["delete"]), cadena),
      eq: (col: string, val: unknown) => (llamadas.push(["eq", col, val]), cadena),
      then: (ok: (r: unknown) => void) => ok({ data: null, error: null }),
    };
    const db = { from: (t: string) => (llamadas.push(["from", t]), cadena) };
    await real(db as never, 3, 5);
    expect(llamadas).toEqual([["from", "reglas"], ["delete"], ["eq", "cuenta_id", 3], ["eq", "id", 5]]);
  });
});
