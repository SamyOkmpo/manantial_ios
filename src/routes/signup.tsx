import { createFileRoute, redirect } from "@tanstack/react-router";

// Crear cuenta vive en la misma pantalla que entrar (/login, segmentado
// «Entrar · Crear cuenta»). Esta ruta se queda para no romper enlaces viejos.
export const Route = createFileRoute("/signup")({
  beforeLoad: () => {
    throw redirect({ to: "/login", search: { modo: "crear" }, replace: true });
  },
});
