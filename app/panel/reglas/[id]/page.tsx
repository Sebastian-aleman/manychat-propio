import { notFound } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { listarReglas } from "@/lib/db/panel";
import { contextoPanel } from "@/lib/panel";
import { eliminarRegla } from "../acciones";
import { FormularioRegla } from "../formulario";
import { BotonEnviar } from "../../_cliente";
import { Aviso, Titulo } from "../../_ui";

export default async function EditarRegla({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  await requerirAdmin();
  const [{ db, actual }, { id }, { error }] = await Promise.all([contextoPanel(), params, searchParams]);
  if (!actual) return null;
  const reglas = await listarReglas(db, actual.id);
  const regla = reglas.find((r) => r.id === Number(id));
  if (!regla) notFound();
  return (
    <>
      <Titulo
        accion={
          <form action={eliminarRegla}>
            <input type="hidden" name="id" value={regla.id} />
            <BotonEnviar variante="peligro" pendiente="Eliminando…" confirmar={`¿Eliminar la regla "${regla.palabra_clave}"? No se puede deshacer.`}>
              Eliminar
            </BotonEnviar>
          </form>
        }
      >
        Editar regla
      </Titulo>
      {error && <Aviso>{error}</Aviso>}
      <FormularioRegla regla={regla} cuentaId={actual.id} otras={reglas} />
    </>
  );
}
