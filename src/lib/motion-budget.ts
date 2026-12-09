/**
 * Presupuesto de movimiento: marca <html> cuando el dispositivo no da para
 * animaciones caras y el CSS las simplifica (ver «Bajo consumo» en styles.css).
 *
 *  · `low-fps`: MEDIDO. Con «Ahorro de energía» Safari limita la página a
 *    ~30 fps y baja la GPU; lo que no es transform/opacity se dibuja a 30 fps
 *    a tirones (p. ej. la tarjeta del devocional que crece al abrirlo, que
 *    anima ancho y alto). No hay API para saberlo: se mide el intervalo entre
 *    fotogramas en reposo. Dos medidas lentas seguidas (≥ 25 ms de mediana)
 *    lo activan; una rápida (≤ 20 ms) lo quita. Se vuelve a medir al volver a
 *    la app y cada 45 s con la app a la vista (≈ 1 s de rAF: despreciable).
 *  · `low-end`: ESTÁTICO. Android con ≤ 3 GB de RAM o ≤ 4 núcleos (gama baja):
 *    ahí el desenfoque (backdrop-filter) es lo más caro de pintar.
 */

const SLOW_MS = 25;
const FAST_MS = 20;
const SAMPLE_FRAMES = 40;
const RECHECK_MS = 45_000;

function medianFrameMs(): Promise<number | null> {
  return new Promise((resolve) => {
    if (document.visibilityState !== "visible") return resolve(null);
    const deltas: number[] = [];
    let last = 0;
    let n = 0;
    const tick = (t: number) => {
      if (document.visibilityState !== "visible") return resolve(null);
      if (last) deltas.push(t - last);
      last = t;
      if (++n <= SAMPLE_FRAMES + 3) requestAnimationFrame(tick);
      else {
        // Se descartan los primeros (pueden coincidir con trabajo pendiente).
        const s = deltas.slice(3).sort((a, b) => a - b);
        resolve(s.length ? s[Math.floor(s.length / 2)] : null);
      }
    };
    requestAnimationFrame(tick);
  });
}

function isLowEndDevice(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const android = /Android/i.test(navigator.userAgent);
  if (!android) return false;
  return (
    (typeof nav.deviceMemory === "number" && nav.deviceMemory <= 4) ||
    (typeof navigator.hardwareConcurrency === "number" && navigator.hardwareConcurrency <= 4)
  );
}

let started = false;

export function startMotionBudget() {
  if (started || typeof window === "undefined") return;
  started = true;
  const root = document.documentElement;
  if (isLowEndDevice()) root.classList.add("low-end");

  let slowStreak = 0;
  let busy = false;
  const check = async () => {
    if (busy) return;
    busy = true;
    try {
      const ms = await medianFrameMs();
      if (ms === null) return;
      if (ms >= SLOW_MS) {
        slowStreak++;
        if (slowStreak >= 2) root.classList.add("low-fps");
        else setTimeout(check, 1000);
      } else {
        slowStreak = 0;
        if (ms <= FAST_MS) root.classList.remove("low-fps");
      }
    } finally {
      busy = false;
    }
  };

  const idle = (fn: () => void, ms: number) =>
    setTimeout(() => {
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void) => void })
        .requestIdleCallback;
      if (ric) ric(fn);
      else fn();
    }, ms);

  idle(check, 2500);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") idle(check, 800);
  });
  setInterval(() => {
    if (document.visibilityState === "visible") void check();
  }, RECHECK_MS);
}
