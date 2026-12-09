// Lógica compartida para instalar la PWA: detección de plataforma + captura
// GLOBAL del evento `beforeinstallprompt`.
//
// Por qué a nivel de módulo: en Android/Chrome ese evento puede dispararse
// ANTES de que monte cualquier componente React. Si solo escucháramos desde el
// componente (como antes), el evento ya habría pasado y el botón "Instalar"
// nunca aparecía. Aquí el listener se registra en cuanto se importa el módulo
// (lo importa __root.tsx), guardamos el evento y avisamos a los suscriptores
// cuando llega o cuando la app se instala.

export const PWA_ALLOWED_HOST = "manantial-mu.vercel.app";
const DISMISS_KEY = "manantial.pwaInstall.dismissed";

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const cb of listeners) cb();
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    // Evitar el mini-infobar de Chrome; el diálogo lo lanzamos nosotros.
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    setInstallDismissed();
    emit();
  });
}

/** Se suscribe a cambios de disponibilidad del diálogo/instalación. */
export function subscribeInstall(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** Hay un diálogo de instalación nativo listo para lanzarse (Android/Chrome). */
export function canPromptInstall(): boolean {
  return deferredPrompt !== null;
}

/** Lanza el diálogo nativo de instalación si está disponible. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferredPrompt) return "unavailable";
  try {
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === "accepted") setInstallDismissed();
    deferredPrompt = null;
    emit();
    return choice.outcome;
  } catch {
    deferredPrompt = null;
    emit();
    return "dismissed";
  }
}

/** La app ya está abierta como PWA instalada (pantalla de inicio). */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    // iOS Safari: propiedad no estándar cuando corre desde la pantalla de inicio.
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const iPhoneiPad = /iphone|ipad|ipod/i.test(ua);
  // iPadOS 13+ se identifica como Mac: se distingue por el soporte táctil.
  const maxTouch = (navigator as unknown as { maxTouchPoints?: number }).maxTouchPoints ?? 0;
  const iPadOS = navigator.platform === "MacIntel" && maxTouch > 1;
  return iPhoneiPad || iPadOS;
}

export function isAndroid(): boolean {
  return typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);
}

/** Solo el host de producción registra el SW y permite instalar de verdad. */
export function isInstallHost(): boolean {
  return typeof window !== "undefined" && window.location.hostname === PWA_ALLOWED_HOST;
}

export function isInstallDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

export function setInstallDismissed() {
  try {
    localStorage.setItem(DISMISS_KEY, "1");
  } catch {
    /* almacenamiento no disponible */
  }
}

export const OPEN_INSTALL_EVENT = "manantial:open-install";

/** ¿Hay entrada de instalación en Perfil? (no instalada y host de producción) */
export function canShowInstallEntry(): boolean {
  return !isStandalone() && isInstallHost();
}

/** Abre (y lleva a) la entrada "Poner en pantalla de inicio" del Perfil. */
export function openInstallEntry() {
  window.dispatchEvent(new Event(OPEN_INSTALL_EVENT));
}
