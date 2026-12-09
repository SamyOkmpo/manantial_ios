import { Toaster as Sonner } from "sonner";
import { AlertCircle, AlertTriangle, Check, Info, Loader2 } from "lucide-react";
import { toastIcon } from "@/lib/toast-icon";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * Mensajes emergentes con lenguaje de iOS: cápsula OPACA (sin blur) con icono
 * en círculo tonal, título en seminegrita y detalle debajo si lo hay. Un
 * mensaje con icono propio lo pasa con `{ icon: <Heart … /> }`; los tipos
 * success/error/warning/info traen el suyo. Bajan desde ARRIBA, como las
 * notificaciones de iOS: abajo tapaban la pastilla del lector y la barra.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      gap={8}
      position="top-center"
      offset={{ top: "calc(env(safe-area-inset-top, 0px) + 0.75rem)" }}
      mobileOffset={{ top: "calc(env(safe-area-inset-top, 0px) + 0.5rem)" }}
      icons={{
        success: toastIcon(Check),
        info: toastIcon(Info),
        warning: toastIcon(AlertTriangle, { tone: "error" }),
        error: toastIcon(AlertCircle, { tone: "error" }),
        loading: toastIcon(Loader2, { spin: true }),
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "group toast w-full flex items-center gap-2.5 rounded-3xl bg-background text-foreground ring-1 ring-border/70 pl-2.5 pr-2.5 py-2 min-h-11 shadow-[0_16px_36px_-14px_rgba(0,0,0,0.4)]",
          icon: "shrink-0 !m-0 !size-7 grid place-items-center",
          content: "min-w-0 flex-1 py-0.5",
          title: "text-body-sm font-semibold leading-snug",
          description: "text-footnote text-muted-foreground leading-snug mt-0.5",
          actionButton:
            "shrink-0 rounded-full bg-primary/12 text-primary text-footnote font-bold px-3 py-1.5 active:scale-95 transition-transform",
          cancelButton:
            "shrink-0 rounded-full bg-muted text-muted-foreground text-footnote font-semibold px-3 py-1.5",
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
