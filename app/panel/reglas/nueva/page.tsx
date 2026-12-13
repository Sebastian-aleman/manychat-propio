import { requerirAdmin } from "@/lib/auth";
import { contextoPanel } from "@/lib/panel";
import { FormularioRegla } from "../formulario";
import { Aviso, Titulo } from "../../_ui";

export default async function NuevaRegla({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requerirAdmin();
  const [{ actual }, { error }] = await Promise.all([contextoPanel(), searchParams]);
  if (!actual) return null;
  return (
    <>
      <Titulo>Nueva regla</Titulo>
      {error && <Aviso>{error}</Aviso>}
      <FormularioRegla cuentaId={actual.id} />
    </>
  );
}
