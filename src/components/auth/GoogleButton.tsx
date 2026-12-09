import { useState } from "react";
import { GoogleIcon } from "@/components/GoogleIcon";
import { signInWithGoogle } from "@/lib/oauth";
import { cn } from "@/lib/utils";

/** «Continuar con Google» de las pantallas de acceso (login y recuperar contraseña). */
export function GoogleButton({
  onError,
  className = "",
  label = "Continuar con Google",
}: {
  onError: (msg: string) => void;
  className?: string;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  async function onClick() {
    setBusy(true);
    const { error } = await signInWithGoogle();
    setBusy(false);
    if (error) onError("No se pudo abrir Google. Inténtalo de nuevo.");
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className={cn(
        "w-full h-12 rounded-2xl bg-secondary/60 ring-1 ring-border text-foreground font-medium text-sm flex items-center justify-center gap-2.5 hover:bg-secondary transition disabled:opacity-60",
        className,
      )}
    >
      <span className="grid place-items-center size-5 rounded-full bg-white shrink-0">
        <GoogleIcon className="size-3.5" />
      </span>
      {busy ? "Abriendo…" : label}
    </button>
  );
}
