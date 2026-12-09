import type { ComponentType, ReactNode } from "react";
import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

// Piezas comunes del panel de administración (Ajustes → General y Apariencia
// las tenían copiadas). El guardado de `app_config` va en `./config`.

export function AdminSpinner() {
  return (
    <div className="flex items-center justify-center py-20">
      <div className="size-6 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
    </div>
  );
}

export function Section({
  icon: Icon,
  title,
  children,
}: {
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="mb-8">
      <div className="flex items-center gap-2 mb-4">
        <Icon className="size-4 text-primary" strokeWidth={1.6} />
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      </div>
      <div className="rounded-2xl bg-card ring-1 ring-border p-5 flex flex-col gap-5">
        {children}
      </div>
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <Label className="text-xs text-muted-foreground uppercase tracking-wide">{label}</Label>
      )}
      {children}
      {hint && <p className="text-caption text-muted-foreground/70">{hint}</p>}
    </div>
  );
}

/** Barra de guardado SIEMPRE a la vista (antes el botón quedaba al final de
 *  una página larga). Se pega encima de la barra inferior del panel. */
export function SaveBar({
  dirty,
  pending,
  saved,
  error,
  onSave,
}: {
  dirty: boolean;
  pending: boolean;
  saved: boolean;
  error: boolean;
  onSave: () => void;
}) {
  return (
    <div className="sticky z-30 mt-6 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-4">
      <div className="flex items-center gap-3 rounded-2xl bg-card ring-1 ring-border shadow-lg px-3 py-2.5">
        <Button onClick={onSave} disabled={pending || (!dirty && !error)}>
          <Save className="size-4 mr-2" />
          {pending ? "Guardando…" : "Guardar cambios"}
        </Button>
        <p
          className={
            "text-xs min-w-0 " +
            (error ? "text-destructive" : dirty ? "text-warning" : "text-muted-foreground")
          }
          role="status"
        >
          {error
            ? "No se pudo guardar. Inténtalo de nuevo."
            : dirty
              ? "Hay cambios sin guardar"
              : saved
                ? "Guardado"
                : "Sin cambios"}
        </p>
      </div>
    </div>
  );
}
