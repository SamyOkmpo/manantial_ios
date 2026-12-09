import { Link } from "@tanstack/react-router";
import { UserPlus } from "lucide-react";
import { useIsNativeApp } from "@/hooks/useIsNativeApp";

export function GuestNudge() {
  const native = useIsNativeApp();
  return (
    <div className="mx-5 mt-4 rounded-2xl bg-primary/8 border border-primary/20 p-4 flex items-start gap-3">
      <UserPlus className="size-5 text-primary shrink-0 mt-0.5" strokeWidth={1.5} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground">Estás como invitado</p>
        <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
          Si cambias de dispositivo o {native ? "borras la app" : "borras los datos del navegador"}{" "}
          perderás tu progreso. Crea una cuenta para conservar tus favoritos, logros y racha de
          lectura.
        </p>
        <div className="flex gap-2 mt-3">
          <Link
            to="/login"
            search={{ modo: "crear" }}
            className="btn-tint text-xs font-semibold px-3 py-1.5 rounded-xl"
          >
            Crear cuenta
          </Link>
          <Link
            to="/login"
            className="text-xs font-semibold text-primary px-3 py-1.5 rounded-xl ring-1 ring-primary/30 hover:bg-primary/10 transition"
          >
            Iniciar sesión
          </Link>
        </div>
      </div>
    </div>
  );
}
