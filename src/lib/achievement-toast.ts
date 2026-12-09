import { toast } from "sonner";
import { syncAchievements } from "@/lib/achievements.functions";

/** Tras una acción fuera del lector (aceptar una amistad, comentar) que puede
 *  dar un logro: sincroniza y lo celebra con un aviso. En el lector y el
 *  devocional se celebran con su tarjeta propia (useCelebrationQueue). Falla
 *  en silencio: el logro se gana igual en la siguiente sincronización. */
export async function syncAndToastAchievements(): Promise<void> {
  try {
    const { newlyUnlocked } = await syncAchievements({
      data: { tzOffsetMin: -new Date().getTimezoneOffset() },
    });
    for (const a of newlyUnlocked) {
      toast.success(`Logro conseguido: ${a.label}`, { description: a.desc, duration: 4500 });
    }
  } catch {
    /* sin red */
  }
}
