import { vi } from "vitest";
import type { Alerta } from "@/lib/alertas";
import { RepositorioMemoria } from "@/lib/db/memoria";
import type { Cuenta, Regla } from "@/lib/db/tipos";
import type { Contexto } from "@/lib/dependencias";
import type { ClienteN8n } from "@/lib/n8n";
import { clienteMock } from "./cliente-mock";
import { CLAVE_PRUEBA, cuenta, regla } from "./payloads";

/** Contexto completo con repo en memoria, un cliente de Instagram falso por cuenta y alertas capturadas. */
export function contextoPrueba(datos: { cuentas?: Cuenta[]; reglas?: Regla[]; ahora?: Date } = {}) {
  const repo = new RepositorioMemoria({ cuentas: datos.cuentas ?? [cuenta()], reglas: datos.reglas ?? [regla()] });
  let ahora = datos.ahora ?? new Date("2026-12-11T12:00:00Z");
  repo.reloj = () => ahora;

  const clientes = new Map<number, ReturnType<typeof clienteMock>>();
  const clienteDe = (cuentaId: number) => {
    if (!clientes.has(cuentaId)) clientes.set(cuentaId, clienteMock());
    return clientes.get(cuentaId)!;
  };

  const alertas: Alerta[] = [];
  const n8n = { pedirRespuesta: vi.fn<ClienteN8n["pedirRespuesta"]>(async () => ({ respuesta: "¡Hola! ¿En qué te ayudo?" })) };

  const ctx: Contexto = {
    repo,
    crearCliente: (c) => clienteDe(c.id),
    clave: CLAVE_PRUEBA,
    alertar: async (a) => {
      alertas.push(a);
    },
    n8n,
    pausaBotHoras: 12,
    esperaEcoMs: 0,
    ahora: () => ahora,
    urlBase: "https://app.test",
  };

  return {
    ctx,
    repo,
    clienteDe,
    alertas,
    n8n,
    /** Avanza el reloj compartido por el contexto y el repo. */
    avanzar(ms: number) {
      ahora = new Date(ahora.getTime() + ms);
    },
    fijarAhora(fecha: Date) {
      ahora = fecha;
    },
  };
}
