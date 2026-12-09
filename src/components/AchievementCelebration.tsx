import { AchievementGlyph } from "@/components/streak/AchievementGlyph";
import { tierSolidBackground } from "@/components/streak/tier-style";
import { useEffect, useRef } from "react";
import { TIER_META, type AchievementMeta } from "@/lib/achievements";
import { haptic } from "@/lib/haptics";
import { useSheetExit } from "@/hooks/useSheetExit";
import { BottomSheet, SheetGrabber } from "@/components/ui/bottom-sheet";
import { BodyPortal } from "@/components/ui/body-portal";

/**
 * Logro recién desbloqueado. MISMA hoja que la celebración de la racha
 * (StreakCelebration → CompactCelebration): vidrio iOS `.celebration-glass`,
 * asa, ficha de 56 px, rótulo, título y «Toca para continuar». Antes era una
 * tarjeta blanca centrada con su propio velo desenfocado y, al salir detrás de
 * la hoja de la racha, parecían de dos apps distintas. Si se desbloquean
 * varios a la vez, quien la usa los encola y la vuelve a montar.
 */

const AUTO_DISMISS_MS = 4800;

export function AchievementCelebration({
  achievement,
  onDone,
}: {
  achievement: AchievementMeta;
  onDone: () => void;
}) {
  const sheet = useSheetExit(onDone);
  const tm = TIER_META[achievement.tier];
  const dismissRef = useRef(sheet.dismiss);
  dismissRef.current = sheet.dismiss;
  useEffect(() => {
    haptic("success");
    const t = setTimeout(() => dismissRef.current(), AUTO_DISMISS_MS);
    return () => clearTimeout(t);
  }, []);

  return (
    <BodyPortal>
      <BottomSheet
        sheet={sheet}
        label="Logro desbloqueado"
        zIndex="z-[120]"
        scrimClassName="celebration-scrim"
        className="celebration-glass rounded-t-4xl px-6 pt-2 text-center"
        style={{ paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}
      >
        <SheetGrabber />
        <div onClick={() => sheet.dismiss()} className="pt-2">
          {/* Color de SU rareza (antes todos dorados: un común se veía como un
              legendario). */}
          <div
            className="size-14 mx-auto rounded-2xl flex items-center justify-center text-white animate-[celebFlame_1.6s_ease-in-out_0.4s_infinite]"
            style={{
              background: tierSolidBackground(tm.hex),
              boxShadow: `0 10px 24px -8px color-mix(in oklab, ${tm.hex} 60%, transparent)`,
            }}
          >
            <AchievementGlyph id={achievement.id} size={28} className="text-white" />
          </div>
          <p
            className="mt-3 text-2xs uppercase tracking-eyebrow-wide font-semibold"
            style={{ color: tm.hex }}
          >
            {achievement.kind === "milestone" ? "Hito alcanzado" : "Logro desbloqueado"} ·{" "}
            {tm.label}
          </p>
          <p className="mt-1 font-display text-[28px] font-medium leading-tight text-foreground text-balance">
            {achievement.label}
          </p>
          <p className="mt-1.5 text-label text-foreground/75">{achievement.desc}</p>
          <p className="mt-4 text-2xs text-muted-foreground/50">Toca para continuar</p>
        </div>
        <style>{`
          @keyframes celebFlame { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.06); } }
        `}</style>
      </BottomSheet>
    </BodyPortal>
  );
}
