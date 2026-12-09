import { Sun } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useKeepAwakePref } from "@/lib/keep-awake";

/**
 * Interruptor «Pantalla encendida» del menú del capítulo (el mismo ajuste que
 * Perfil → Lectura). No cierra el menú: se ve el cambio al momento. Sin
 * soporte del navegador no se pinta.
 */
export function KeepAwakeRow() {
  const { supported, on, setOn } = useKeepAwakePref();
  if (!supported) return null;
  return (
    <label className="mt-3 flex items-center gap-3.5 w-full px-3.5 py-3 rounded-2xl bg-foreground/[0.03] ring-1 ring-border/50 cursor-pointer">
      <span className="grid place-items-center size-9 rounded-lg shrink-0 bg-foreground/[0.06] text-foreground/70">
        <Sun className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-callout font-semibold text-foreground leading-tight tracking-[-0.01em]">
          Pantalla encendida
        </span>
        <span className="block text-footnote text-muted-foreground mt-[3px] leading-snug">
          No se apaga mientras lees
        </span>
      </span>
      <Switch checked={on} onCheckedChange={setOn} aria-label="Mantener la pantalla encendida" />
    </label>
  );
}
