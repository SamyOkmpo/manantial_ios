import { useEffect, useState } from "react";
import { Vibrate } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { IS_IOS, haptic, hapticsEnabled, setHapticsEnabled } from "@/lib/haptics";

/**
 * Perfil → Vibración. En iPhone el interruptor es el NATIVO de iOS
 * (`<input type="checkbox" switch>`): vibra él solo al cambiarlo, así que
 * sirve también de prueba: si al tocarlo no se siente nada, la vibración está
 * apagada en el teléfono (Ajustes → Sonidos y vibraciones → Respuesta háptica
 * del sistema), no es cosa de la app.
 */
export function HapticsSetting() {
  // Ambos se leen al montar: en el servidor no hay localStorage ni navegador,
  // y decidirlo en el primer render desajustaba la hidratación.
  const [on, setOn] = useState(true);
  const [ios, setIos] = useState(false);
  useEffect(() => {
    setOn(hapticsEnabled());
    setIos(IS_IOS);
  }, []);
  const change = (v: boolean) => {
    setHapticsEnabled(v);
    setOn(v);
    if (v && !ios) haptic("medium");
  };
  return (
    <div className="mt-3 px-4 py-3.5 rounded-2xl bg-card ring-1 ring-border flex items-center gap-3">
      <div className="glass-icon size-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
        <Vibrate className="size-4 text-primary" strokeWidth={1.7} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground">Vibración</p>
        <p className="text-caption text-muted-foreground leading-snug">
          Un toque suave al seleccionar y en lo importante
        </p>
      </div>
      {ios ? (
        <input
          type="checkbox"
          // @ts-expect-error — atributo de Safari 17.4+ (interruptor nativo con háptica)
          switch=""
          checked={on}
          onChange={(e) => change(e.target.checked)}
          aria-label="Vibración"
          className="shrink-0 accent-primary"
          // Tamaño fijo: sin él Safari lo dibujaba enorme (crece con la fuente).
          style={{ width: 44, height: 26, margin: 0 }}
        />
      ) : (
        <Switch checked={on} onCheckedChange={change} aria-label="Vibración" />
      )}
    </div>
  );
}
