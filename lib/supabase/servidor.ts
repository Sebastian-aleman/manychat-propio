import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { configAuth } from "@/lib/config";

/**
 * Cliente de Supabase Auth para Server Components, Server Actions y Route Handlers.
 * Usa la clave anon: solo sirve para la sesión. Los datos se leen con la service role
 * (lib/db) DESPUÉS de comprobar que el usuario es el admin.
 */
export async function clienteAuth() {
  const { url, anonKey } = configAuth();
  const almacen = await cookies();
  return createServerClient(url, anonKey, {
    cookies: {
      getAll: () => almacen.getAll(),
      setAll: (lista) => {
        try {
          for (const { name, value, options } of lista) almacen.set(name, value, options);
        } catch {
          // En Server Components no se pueden escribir cookies; el proxy refresca la sesión.
        }
      },
    },
  });
}
