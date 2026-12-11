import { requerirAdmin } from "@/lib/auth";
import { contextoPanel, mediaDeCuenta } from "@/lib/panel";
import { FormularioRegla } from "../formulario";
import { Aviso, Titulo } from "../../_ui";

export default async function NuevaRegla({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requerirAdmin();
  const { actual } = await contextoPanel();
  if (!actual) return null;
  const [{ media, error: errorMedia }, { error }] = await Promise.all([mediaDeCuenta(actual.id), searchParams]);
  return (
    <>
      <Titulo>Nueva regla</Titulo>
      {error && <Aviso>{error}</Aviso>}
      <FormularioRegla media={media} errorMedia={errorMedia} />
    </>
  );
}
