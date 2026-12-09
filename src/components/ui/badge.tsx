import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

// Solo lo usa el panel. Estados que se distinguen por FORMA y no solo por
// color, y sin bloques sólidos: solo lo que está en vivo lleva color.
const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-semibold whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "bg-primary/10 text-primary ring-1 ring-inset ring-primary/25",
        secondary: "bg-muted/70 text-muted-foreground",
        destructive: "bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/30",
        outline: "text-muted-foreground ring-1 ring-inset ring-border",
        /** En vivo / publicado hoy: el único con color, con su punto. */
        live: "bg-success/12 text-success ring-1 ring-inset ring-success/30 before:content-[''] before:size-1.5 before:rounded-full before:bg-current",
        /** Programado: contorno fino del primario, sin relleno. */
        scheduled: "text-primary ring-1 ring-inset ring-primary/35",
        /** Borrador / inactivo: contorno punteado gris. */
        draft: "text-muted-foreground border border-dashed border-muted-foreground/50 py-px",
        /** Archivado / pasado: solo texto. */
        muted: "text-muted-foreground/80 font-medium px-0",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
