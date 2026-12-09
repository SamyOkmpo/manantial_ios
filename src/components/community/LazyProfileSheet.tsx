import { lazy, Suspense, type ComponentProps } from "react";

// La hoja del perfil solo aparece al tocar un nombre: se carga bajo demanda
// (trae la tabla de logros, los dibujos del camino y la lógica de amigos) para
// no engordar Inicio, Contenido ni el devocional, que solo la ABREN.
const Sheet = lazy(() =>
  import("@/components/community/PublicProfileSheet").then((m) => ({
    default: m.PublicProfileSheet,
  })),
);

export function PublicProfileSheet(props: ComponentProps<typeof Sheet>) {
  return (
    <Suspense fallback={null}>
      <Sheet {...props} />
    </Suspense>
  );
}
