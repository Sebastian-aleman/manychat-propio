import { crearAlertador, type Alertador } from "@/lib/alertas";
import { alertaEmail, alertaTelegram, alertaWebhookUrl, claveCifrado, configInstagram, configSupabase, pausaBotHoras, urlBasePublica } from "@/lib/config";
import { crearClienteN8n, type ClienteN8n } from "@/lib/n8n";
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
  n8n: ClienteN8n;
  pausaBotHoras: number;
  /** Espera antes de re-chequear un eco no reconocido. */
  esperaEcoMs: number;
  ahora: () => Date;
  /** Base pública de la app para los links de archivos de las reglas (APP_URL). */
  urlBase: string | null;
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
    alertar: crearAlertador({ url: alertaWebhookUrl(), telegram: alertaTelegram(), email: alertaEmail() }),
    n8n: crearClienteN8n(),
    pausaBotHoras: pausaBotHoras(),
    esperaEcoMs: 3000,
    ahora: () => new Date(),
    urlBase: urlBasePublica(),
    crearCliente: (cuenta) =>
      crearClienteInstagram({
        apiBaseUrl: ig.apiBaseUrl,
        apiVersion: ig.apiVersion,
        obtenerToken: async () => tokenDeCuenta(cuenta, clave),
      }),
  };
}
