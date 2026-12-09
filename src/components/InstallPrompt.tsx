import { isNativeApp } from "@/lib/native";
import { useEffect, useRef, useState } from "react";
import { useIsoLayoutEffect } from "@/hooks/useIsoLayoutEffect";
import { Download, Share, Plus, X, MoreVertical, ChevronRight } from "lucide-react";
import {
  canPromptInstall,
  isInstallDismissed,
  isInstallHost,
  OPEN_INSTALL_EVENT,
  isAndroid,
  isIos,
  isStandalone,
  promptInstall,
  setInstallDismissed,
  subscribeInstall,
} from "@/lib/pwa-install";

// Pasos manuales de iOS (Safari no tiene diálogo de instalación).
function IosSteps() {
  return (
    <ol className="mt-2.5 space-y-1.5 text-xs text-foreground/80">
      <li className="flex items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/12 text-2xs font-bold text-primary">
          1
        </span>
        <span className="flex items-center gap-1">
          Toca
          <Share className="size-3.5 text-primary" strokeWidth={1.8} />
          Compartir
        </span>
      </li>
      <li className="flex items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/12 text-2xs font-bold text-primary">
          2
        </span>
        <span className="flex items-center gap-1">
          Elige
          <Plus className="size-3.5 text-primary" strokeWidth={1.8} />
          «Añadir a inicio»
        </span>
      </li>
      <li className="flex items-start gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/12 text-2xs font-bold text-primary">
          3
        </span>
        {/* iOS aísla el almacenamiento de la app instalada del de Safari: lo
            guardado aquí (progreso de invitado o sesión) NO viaja a la app. */}
        <span>
          Si ya guardaste progreso aquí,{" "}
          <strong className="font-semibold">crea tu cuenta antes</strong> e inicia sesión en la app:
          en iPhone la app instalada no comparte datos con Safari.
        </span>
      </li>
    </ol>
  );
}

// Ayuda genérica para Android cuando el navegador aún no ofreció el diálogo
// (o no lo soporta): se instala desde el menú del navegador.
function AndroidMenuSteps() {
  return (
    <ol className="mt-2.5 space-y-1.5 text-xs text-foreground/80">
      <li className="flex items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/12 text-2xs font-bold text-primary">
          1
        </span>
        <span className="flex items-center gap-1">
          Abre el menú
          <MoreVertical className="size-3.5 text-primary" strokeWidth={1.8} />
          del navegador
        </span>
      </li>
      <li className="flex items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/12 text-2xs font-bold text-primary">
          2
        </span>
        <span>Elige «Instalar app» o «Añadir a pantalla de inicio»</span>
      </li>
    </ol>
  );
}

/**
 * Tarjeta de onboarding en Inicio. Explica a usuarios nuevos cómo poner
 * Manantial en la pantalla de inicio. Discreta:
 *   · nunca aparece si ya está instalada (standalone),
 *   · se puede cerrar y ya no vuelve,
 *   · solo en el dominio de producción (donde la instalación funciona).
 * Aparece DESDE la primera visita. Es uno de solo DOS sitios con el tutorial
 * (el otro, permanente, es Perfil → InstallAppEntry); el resto de la app solo
 * enlaza a Perfil (ver openInstallEntry). Los pasos (IosSteps/AndroidMenuSteps)
 * se escriben una única vez aquí.
 *
 * iOS: pasos manuales (Compartir → «Añadir a inicio»). Android: botón si Chrome
 * ofreció el diálogo (beforeinstallprompt) o, si no, pasos del menú. Escritorio:
 * solo con diálogo disponible.
 */
export function InstallPrompt() {
  const [visible, setVisible] = useState(false);
  const [ios, setIos] = useState(false);
  const [hasPrompt, setHasPrompt] = useState(false);

  // Layout effect: en iPhone se decide ANTES del primer pintado, así la tarjeta
  // no aparece un instante después empujando el Inicio hacia abajo.
  useIsoLayoutEffect(() => {
    if (isNativeApp() || isStandalone() || !isInstallHost() || isInstallDismissed()) return;

    const iosDevice = isIos();
    setIos(iosDevice);

    if (iosDevice) {
      setVisible(true);
      return;
    }

    // Android: SIEMPRE se muestra — con el botón si Chrome ofreció el diálogo
    // (beforeinstallprompt, que puede no llegar nunca: navegadores dentro de
    // WhatsApp/Instagram, Firefox, heurísticas de Chrome…) y, si no, con los
    // pasos del menú del navegador. Antes, sin ese evento, la tarjeta no
    // aparecía jamás. En escritorio solo con diálogo disponible.
    const android = isAndroid();
    const sync = () => {
      const ready = canPromptInstall();
      setHasPrompt(ready);
      setVisible(ready || android);
    };
    sync();
    return subscribeInstall(sync);
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    setInstallDismissed();
    setVisible(false);
  };

  const install = async () => {
    const outcome = await promptInstall();
    if (outcome !== "unavailable") setVisible(false);
  };

  return (
    <section className="px-5 mt-4">
      <div className="relative rounded-2xl bg-primary/8 border border-primary/20 p-4 pr-9">
        <button
          onClick={dismiss}
          aria-label="Cerrar"
          className="absolute top-3 right-3 text-muted-foreground/60 hover:text-foreground transition"
        >
          <X className="size-4" />
        </button>

        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
            <Download className="size-5" strokeWidth={1.7} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground">Instala Manantial</p>

            {ios ? (
              <>
                <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                  Añádela a tu pantalla de inicio para abrirla como una app, a pantalla completa y
                  sin la barra del navegador.
                </p>
                <IosSteps />
              </>
            ) : (
              <>
                <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                  Ponla en tu pantalla de inicio para abrirla como una app, a pantalla completa y
                  con acceso directo.
                </p>
                {!hasPrompt && <AndroidMenuSteps />}
                {hasPrompt && (
                  <button
                    onClick={install}
                    className="btn-tint mt-3 inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-xl"
                  >
                    <Download className="size-3.5" strokeWidth={2} />
                    Instalar
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * Entrada PERMANENTE en Perfil: "Poner en pantalla de inicio". Siempre
 * disponible (ignora el cierre de la tarjeta y el contador de visitas) mientras
 * la app no esté ya instalada y estemos en el host de producción. Es el sitio
 * fijo donde cualquiera puede encontrar el tutorial cuando quiera.
 */
export function InstallAppEntry({ row = false }: { row?: boolean } = {}) {
  const [available, setAvailable] = useState(false);
  const [ios, setIos] = useState(false);
  const [hasPrompt, setHasPrompt] = useState(false);
  const [open, setOpen] = useState(false);
  const sectionRef = useRef<HTMLDivElement | null>(null);

  // "Ver cómo instalar" desde otra parte del Perfil (p. ej. Notificaciones):
  // despliega los pasos aquí en vez de repetir el tutorial allí.
  useEffect(() => {
    const onOpen = () => {
      setOpen(true);
      sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    window.addEventListener(OPEN_INSTALL_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_INSTALL_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (isNativeApp() || isStandalone() || !isInstallHost()) return;
    setAvailable(true);
    setIos(isIos());
    const sync = () => {
      setHasPrompt(canPromptInstall());
      // Si se instaló durante la sesión, ocultar la entrada.
      if (isStandalone()) setAvailable(false);
    };
    sync();
    return subscribeInstall(sync);
  }, []);

  if (!available) return null;

  const onClick = async () => {
    // Android con diálogo listo: lanzarlo directamente.
    if (!ios && hasPrompt) {
      const outcome = await promptInstall();
      if (outcome === "accepted") setAvailable(false);
      return;
    }
    // iOS o Android sin diálogo: alternar los pasos manuales.
    setOpen((v) => !v);
  };

  // `row`: solo la fila (+ pasos), para ir DENTRO de un grupo del Perfil
  // (Manantial); sin `row`, su propia sección «Aplicación».
  const body = (
    <div ref={sectionRef}>
      <button
        onClick={onClick}
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-secondary/50 transition text-left"
      >
        {/* Cuadrito de color como las demás filas del Perfil. */}
        <div
          className="size-8 rounded-lg flex items-center justify-center shrink-0 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_1px_2px_rgb(0_0_0/0.15)]"
          style={{
            background: "linear-gradient(180deg, color-mix(in oklab, #22a45d 82%, white), #22a45d)",
          }}
        >
          <Download className="size-[17px]" strokeWidth={2} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-body-sm font-medium text-foreground">Poner en pantalla de inicio</p>
          <p className="text-caption text-muted-foreground/80 mt-0.5">
            Ábrela como una app, a pantalla completa
          </p>
        </div>
        <ChevronRight
          className={
            "size-4 text-muted-foreground/50 shrink-0 transition-transform " +
            (open ? "rotate-90" : "")
          }
        />
      </button>

      {open && (
        <div className="px-4 pb-4 pt-0 -mt-1 border-t border-border/50">
          {ios ? <IosSteps /> : <AndroidMenuSteps />}
        </div>
      )}
    </div>
  );
  if (row) return body;
  return (
    <section className="px-5 mt-6 animate-float-up">
      <h2 className="text-caption uppercase tracking-eyebrow text-muted-foreground mb-2 px-1">
        Aplicación
      </h2>
      <div className="rounded-2xl ring-1 ring-border bg-card overflow-hidden">{body}</div>
    </section>
  );
}
