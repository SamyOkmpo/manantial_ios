import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

type Props = {
  open: boolean;
  /** Se llama al tocar «Entendido», fuera de la tarjeta o al agotarse el tiempo. */
  onDismiss: () => void;
  icon: ReactNode;
  title: string;
  body?: ReactNode;
  /** Pastillas tonales bajo el texto (p. ej. «⏮ ⏭ Saltan de versículo»). */
  chips?: ReactNode[];
  /** Botón principal; sin él el aviso es pasivo (se va solo). */
  actionLabel?: string;
  /** Variante pequeña y pasiva (sin velo que capture los toques). */
  compact?: boolean;
};

/**
 * Aviso de «primera vez» anclado ENCIMA de su elemento (el padre debe ser
 * `relative`): tarjeta opaca con flecha que nace del elemento con un pequeño
 * rebote. RENDIMIENTO: sin blur; la entrada/salida es solo transform+opacity.
 * La versión completa pone un velo transparente (portal) para cerrar tocando
 * fuera sin que ese toque active lo que hay debajo.
 */
export function CoachMark({
  open,
  onDismiss,
  icon,
  title,
  body,
  chips,
  actionLabel,
  compact,
}: Props) {
  // Montado durante la animación de salida.
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (open) {
      setMounted(true);
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(r);
    }
    setShown(false);
    const t = setTimeout(() => setMounted(false), 260);
    return () => clearTimeout(t);
  }, [open]);

  if (!mounted) return null;

  return (
    <>
      {!compact &&
        open &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[29]" onClick={onDismiss} aria-hidden="true" />,
          document.body,
        )}
      <div
        role={compact ? "status" : "dialog"}
        aria-label={title}
        className={
          "absolute bottom-full left-1/2 mb-3 z-10 rounded-3xl bg-background text-foreground ring-1 ring-border/70 text-left " +
          (compact ? "w-[15.5rem] p-3" : "w-[18.5rem] p-3.5") +
          " max-w-[calc(100vw-2rem)]"
        }
        style={{
          transformOrigin: "50% calc(100% + 12px)",
          transform: `translateX(-50%) scale(${shown ? 1 : 0.6})`,
          opacity: shown ? 1 : 0,
          transition: shown
            ? "transform 450ms cubic-bezier(0.34,1.56,0.64,1), opacity 200ms ease"
            : "transform 220ms ease-in, opacity 180ms ease-in",
          boxShadow: "0 24px 50px -18px rgba(0,0,0,0.45)",
          pointerEvents: compact ? "none" : undefined,
        }}
      >
        <div className="flex items-start gap-3">
          <span
            className={
              "shrink-0 grid place-items-center bg-primary/12 text-primary " +
              (compact ? "size-8 rounded-lg" : "size-10 rounded-xl")
            }
          >
            {icon}
          </span>
          <div className="min-w-0">
            <p
              className={
                "font-semibold leading-tight " + (compact ? "text-body-sm" : "text-callout")
              }
            >
              {title}
            </p>
            {body && (
              <p className="mt-0.5 text-footnote leading-snug text-muted-foreground">{body}</p>
            )}
          </div>
        </div>
        {chips && chips.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {chips.map((c, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1 rounded-full bg-primary/12 text-primary text-label font-semibold px-2.5 py-1"
              >
                {c}
              </span>
            ))}
          </div>
        )}
        {actionLabel && (
          <button
            onClick={onDismiss}
            className="btn-tint mt-3 w-full rounded-xl text-body-sm font-semibold py-2.5"
          >
            {actionLabel}
          </button>
        )}
        {/* Flecha hacia el elemento */}
        <span
          aria-hidden="true"
          className="absolute left-1/2 -bottom-[7px] size-3.5 -translate-x-1/2 rotate-45 bg-background border-r border-b border-border/70 rounded-[3px]"
        />
      </div>
    </>
  );
}
