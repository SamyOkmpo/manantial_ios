import { WifiOff } from "lucide-react";
import { useOnline } from "@/hooks/useOnline";

/**
 * Indicador MÍNIMO de "sin conexión": un iconito anclado en la esquina superior
 * derecha, sin texto ni botón de cerrar. Comunica solo el estado de red y
 * desaparece solo al reconectar.
 *
 * Lleva una pastilla de fondo (vidrio esmerilado + borde) para que SE VEA sobre
 * cualquier contenido: sin ella —solo el trazo atenuado— resultaba invisible en
 * la práctica. Sigue siendo discreto (pequeño, en la esquina, tono neutro), no
 * la píldora intrusiva de antes.
 *
 * z por DEBAJO de la cabecera fija del lector (z-20): así, cuando esa cabecera
 * está visible (con la racha a la izquierda y el menú ⋮ a la derecha), el ícono
 * queda oculto tras ella y nunca se solapa con esos controles; al ocultarse la
 * cabecera al hacer scroll —y en el resto de páginas, que no tienen cabecera
 * fija— el iconito se ve en la esquina. Queda por encima del contenido normal.
 */
export function OfflineBanner() {
  const online = useOnline();

  if (online) return null;

  return (
    <div
      role="status"
      aria-label="Sin conexión"
      title="Sin conexión"
      className="fixed right-2 z-[15] flex size-8 items-center justify-center rounded-full bg-background/95 text-muted-foreground ring-1 ring-border/70 shadow-sm animate-float-up"
      style={{ top: "max(env(safe-area-inset-top), 0.5rem)" }}
    >
      <WifiOff className="size-4" strokeWidth={2} />
    </div>
  );
}
