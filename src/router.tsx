import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // Defaults globales de React Query. Sin ellos, el cliente arranca con
  // staleTime: 0 + refetchOnWindowFocus: true + refetchOnMount: true, así que
  // CADA query sin ajustes propios se re-pedía en cada montaje y en cada vuelta
  // de foco de la app: al ir de Inicio → Biblia → Inicio se remonta la pantalla
  // y refetcheaba todo (esqueletos parpadeando), y al volver de segundo plano se
  // disparaba una tormenta de refetches. Con un staleTime base los datos
  // recientes se reutilizan (sin recargas al remontar/enfocar) y solo lo
  // realmente viejo se vuelve a pedir; refetchOnWindowFocus queda en false —la
  // app ya invalida a mano lo que debe refrescarse (racha tras leer, etc.) y el
  // contenido del día no debe cambiar de repente delante del usuario. Cada query
  // puede seguir sobreescribiendo esto (p. ej. el texto bíblico usa
  // staleTime: Infinity, y racha/estadísticas su propio staleTime).
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        gcTime: 30 * 60_000,
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
