import { notFound } from "next/navigation";
import { requerirAdmin } from "@/lib/auth";
import { obtenerRegla } from "@/lib/db/panel";
import { contextoPanel, mediaDeCuenta } from "@/lib/panel";
import { FormularioRegla } from "../formulario";
import { Aviso, Titulo } from "../../_ui";

export default async function EditarRegla({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  await requerirAdmin();
  const { db, actual } = await contextoPanel();
  if (!actual) return null;
  const [{ id }, { error }] = await Promise.all([params, searchParams]);
  const regla = await obtenerRegla(db, actual.id, Number(id));
  if (!regla) notFound();
  const { media, error: errorMedia } = await mediaDeCuenta(actual.id);
  return (
    <>
      <Titulo>Editar regla</Titulo>
      {error && <Aviso>{error}</Aviso>}
      <FormularioRegla regla={regla} media={media} errorMedia={errorMedia} />
    </>
  );
}
