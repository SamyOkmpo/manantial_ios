import type { ComponentType, ReactNode } from "react";

// Icono en círculo tonal para los mensajes emergentes (color de la app; rojo
// suave solo en errores). Lo usan el Toaster (iconos por tipo) y los mensajes
// con icono propio.
function dot(children: ReactNode, tone: "primary" | "error" = "primary") {
  return (
    <span
      className={
        "grid place-items-center size-7 rounded-full " +
        (tone === "error" ? "bg-destructive/12 text-destructive" : "bg-primary/12 text-primary")
      }
    >
      {children}
    </span>
  );
}

type IconLike = ComponentType<{ className?: string; strokeWidth?: number; fill?: string }>;

/**
 * Icono propio para un mensaje: `toast("Versículo guardado", { icon: toastIcon(Heart, { filled: true }) })`.
 */
export function toastIcon(
  Icon: IconLike,
  opts?: { filled?: boolean; tone?: "primary" | "error"; spin?: boolean },
) {
  return dot(
    <Icon
      className={"size-4" + (opts?.spin ? " animate-spin" : "")}
      strokeWidth={2.4}
      fill={opts?.filled ? "currentColor" : "none"}
    />,
    opts?.tone,
  );
}
