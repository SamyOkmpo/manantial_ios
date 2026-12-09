import type { ElementType, ReactNode } from "react";

// Plantilla ÚNICA de las páginas de sección (nov. 2026): mismo rótulo, título,
// subtítulo y márgenes en Biblia, Guardados, Contenido, Constancia y Perfil
// (antes unas llevaban rótulo y otras no, y el Perfil usaba el título pequeño).
// Página de sección nueva → <PageHeader>; lista vacía o fallo → <EmptyState>.

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  action,
  className = "",
}: {
  eyebrow: string;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Botón a la derecha del rótulo (p. ej. la campanita de Actividad). Va
   *  en posición absoluta: aparecer tras montar no mueve el título. */
  action?: ReactNode;
  /** Animación de entrada de la página (p. ej. `animate-float-up`). */
  className?: string;
}) {
  return (
    <header className={`relative px-6 pt-12 pb-3 ${className}`}>
      {action && <div className="absolute right-5 top-11">{action}</div>}
      <span className="page-eyebrow">{eyebrow}</span>
      <h1 className="page-title">{title}</h1>
      {subtitle && <p className="page-subtitle">{subtitle}</p>}
    </header>
  );
}

/** «Aún no hay nada» / «No se pudo cargar»: icono, título, explicación y, si
 *  hace falta, una acción. */
export function EmptyState({
  Icon,
  title,
  hint,
  action,
}: {
  Icon: ElementType;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="text-center py-16 px-5">
      <Icon className="size-8 text-muted-foreground/70 mx-auto mb-3" strokeWidth={1.4} />
      <p className="text-body-sm font-medium text-foreground/85">{title}</p>
      {hint && (
        <p className="text-footnote text-muted-foreground mt-1 max-w-[260px] mx-auto">{hint}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
