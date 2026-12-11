import { crearAlertador, type Alertador } from "@/lib/alertas";
import { alertaWebhookUrl, claveCifrado, configInstagram, configSupabase } from "@/lib/config";
import { crearClienteSupabase, crearRepositorioSupabase } from "@/lib/db/supabase";
import type { Cuenta, Repositorio } from "@/lib/db/tipos";
import { crearClienteInstagram } from "@/lib/instagram/client";
import type { ClienteInstagram } from "@/lib/instagram/tipos";
import { tokenDeCuenta } from "@/lib/token";

/** Todo lo que necesitan el webhook y los crons. En tests se reemplaza por mocks. */
export interface Contexto {
  repo: Repositorio;
  /** Cliente de la API de Instagram autenticado con el token de esa cuenta. */
  crearCliente: (cuenta: Cuenta) => ClienteInstagram;
  clave: Buffer;
  alertar: Alertador;
  ahora: () => Date;
}

/** Construye las dependencias reales (Supabase + API de Instagram). */
export function obtenerContexto(): Contexto {
  const ig = configInstagram();
  const sb = configSupabase();
  const clave = claveCifrado();
  const repo = crearRepositorioSupabase(crearClienteSupabase(sb.url, sb.serviceRoleKey));

  return {
    repo,
    clave,
    alertar: crearAlertador({ url: alertaWebhookUrl() }),
    ahora: () => new Date(),
    crearCliente: (cuenta) =>
      crearClienteInstagram({
        apiBaseUrl: ig.apiBaseUrl,
        apiVersion: ig.apiVersion,
        obtenerToken: async () => tokenDeCuenta(cuenta, clave),
      }),
  };
}
