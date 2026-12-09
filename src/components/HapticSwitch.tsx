import { useEffect, useState } from "react";
import { HAPTIC_SWITCH_ID, hapticsEnabled, onHapticsPrefChange } from "@/lib/haptics";
import { isNativeApp } from "@/lib/native";

/**
 * Interruptor nativo OCULTO para la háptica de iPhone (iOS 26).
 *
 * iOS solo vibra cuando el USUARIO cambia un `<input type="checkbox" switch>`:
 * pulsarlo por código (`label.click()`, lo que hacía `iosTick`) ya no vibra en
 * iOS 26. Pero tocar un `<label for="…">` sí cuenta como tocar el interruptor.
 * Por eso los sitios donde queremos el «toque» (seleccionar un versículo) se
 * pintan como `<label htmlFor={HAPTIC_SWITCH_ID}>`: el toque real del usuario
 * cambia este interruptor y el sistema vibra.
 *
 * Fijo y transparente, en el centro de la pantalla (no `display:none`: así es seguro que el navegador lo
 * trate como un control real) y dentro de la pantalla (si estuviera fuera,
 * enfocarlo podría desplazar la página). Con la vibración apagada en Perfil va
 * `disabled`: el label ya no lo cambia y no vibra.
 */
export function HapticSwitch() {
  const [enabled, setEnabled] = useState(true);
  useEffect(() => {
    // App nativa: vibra `haptic()` con el motor de iOS (@capacitor/haptics);
    // si el interruptor también cambiara, el versículo vibraría dos veces.
    const native = isNativeApp();
    setEnabled(hapticsEnabled() && !native);
    // El clic sintético que el label manda al interruptor NO debe llegar a
    // nadie más (los detectores de «tocar fuera» cerraban hojas).
    const stop = (e: MouseEvent) => {
      if ((e.target as HTMLElement | null)?.id === HAPTIC_SWITCH_ID) e.stopImmediatePropagation();
    };
    window.addEventListener("click", stop, { capture: true });
    const off = onHapticsPrefChange((on) => setEnabled(on && !native));
    return () => {
      window.removeEventListener("click", stop, { capture: true });
      off();
    };
  }, []);
  return (
    <input
      id={HAPTIC_SWITCH_ID}
      type="checkbox"
      {...{ switch: "" }}
      disabled={!enabled}
      tabIndex={-1}
      aria-hidden="true"
      readOnly={false}
      style={{
        position: "fixed",
        // En medio de la pantalla, NO en la esquina de arriba: en la PWA
        // (viewport-fit=cover) top:0 cae bajo la barra de estado / isla,
        // zona que iOS reserva, y ahí el toque del label no vibraba.
        top: "50%",
        left: "50%",
        width: 1,
        height: 1,
        opacity: 0,
        pointerEvents: "none",
        margin: 0,
      }}
    />
  );
}
