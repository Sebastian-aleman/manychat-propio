import { configInstagram, configSupabase } from "@/lib/config";
import { crearRepositorioSupabase } from "@/lib/db/supabase";
import type { Repositorio } from "@/lib/db/tipos";
import { crearClienteInstagram } from "@/lib/instagram/client";
import type { ClienteInstagram } from "@/lib/instagram/tipos";
import { tokenVigente } from "@/lib/token";

export interface Dependencias {
  repo: Repositorio;
  cliente: ClienteInstagram;
  igUserId: string;
  tokenEntorno?: string;
}

/** Construye las dependencias reales (Supabase + API de Instagram). Se mockea en tests. */
export function obtenerDependencias(): Dependencias {
  const ig = configInstagram();
  const sb = configSupabase();
  const repo = crearRepositorioSupabase(sb.url, sb.serviceRoleKey);

  let tokenCache: Promise<string> | null = null;
  const cliente = crearClienteInstagram({
    apiBaseUrl: ig.apiBaseUrl,
    apiVersion: ig.apiVersion,
    obtenerToken: () => (tokenCache ??= tokenVigente(repo, ig.accessToken)),
  });

  return { repo, cliente, igUserId: ig.igUserId, tokenEntorno: ig.accessToken };
}
