import { Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";

/**
 * Chip de retroceso a la lista de libros, compartido por las pantallas que
 * cuelgan de la sección Biblia (libro, buscar…). Además del estilo (pastilla
 * con buen área de toque, coherente con el lector), marca la reanudación como
 * consumida para que /biblia NO rebote al último capítulo por su
 * auto-reanudación — misma lógica que el tab "Biblia". Tenerlo en un solo sitio
 * evita que vuelva a haber botones "La Biblia" desactualizados/inconsistentes.
 */
export function BackToBiblia({ className = "" }: { className?: string }) {
  return (
    <Link
      to="/biblia"
      onClick={() => {
        try {
          sessionStorage.setItem("manantial.lastRead.resumed", "1");
        } catch {
          /* almacenamiento no disponible */
        }
      }}
      className={
        "inline-flex items-center gap-1.5 h-9 pl-2.5 pr-3.5 rounded-full bg-card ring-1 ring-border shadow-sm text-footnote font-medium text-foreground hover:ring-primary/30 transition-colors " +
        className
      }
    >
      <ChevronLeft className="size-4 text-primary" />
      <span>La Biblia</span>
    </Link>
  );
}
