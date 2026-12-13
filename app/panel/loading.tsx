import { Esqueleto, Tarjeta } from "./_ui";

/** Se muestra al instante al navegar entre secciones mientras el servidor arma la página. */
export default function Cargando() {
  return (
    <div role="status" aria-label="Cargando">
      <div className="mb-4 flex items-center justify-between">
        <Esqueleto className="h-7 w-40" />
        <Esqueleto className="h-9 w-28 rounded-lg" />
      </div>
      <ul className="flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <li key={i}>
            <Tarjeta className="flex gap-3">
              <Esqueleto className="h-20 w-14 shrink-0" />
              <div className="flex flex-1 flex-col gap-2">
                <Esqueleto className="h-4 w-1/3" />
                <Esqueleto className="h-4 w-full" />
                <Esqueleto className="h-4 w-2/3" />
              </div>
            </Tarjeta>
          </li>
        ))}
      </ul>
    </div>
  );
}
