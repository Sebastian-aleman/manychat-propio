import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Refresca la sesión de Supabase Auth en cada visita al panel y manda a /login si no hay sesión.
 * La comprobación de que el correo sea ADMIN_EMAIL se hace en el servidor (lib/auth.ts).
 */
export async function proxy(request: NextRequest) {
  let respuesta = NextResponse.next({ request });
  const url = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!url || !anonKey) return NextResponse.redirect(new URL("/login?error=config", request.url));

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (lista) => {
        for (const { name, value } of lista) request.cookies.set(name, value);
        respuesta = NextResponse.next({ request });
        for (const { name, value, options } of lista) respuesta.cookies.set(name, value, options);
      },
    },
  });

  // getClaims valida el JWT localmente (claves públicas cacheadas) y refresca la sesión si está
  // por vencer; getUser haría una petición al servidor de Auth en cada navegación.
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) return NextResponse.redirect(new URL("/login", request.url));
  return respuesta;
}

export const config = {
  matcher: ["/panel/:path*"],
};
