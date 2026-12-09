/**
 * Aspecto de la racha: SOLO fuego. Antes había una preferencia «fuego / agua»
 * en el perfil; se retiró (nov. 2026) para que la racha se vea igual en todas
 * partes. Los componentes importan este objeto y lucide `Flame`.
 */
export const STREAK_LOOK = {
  /** Emoji para los mensajes de racha. */
  emoji: "🔥",
  /** Color de texto cuando la racha está "prendida" (viva y asegurada hoy). */
  litText: "text-streak",
  /** Clase fill para el icono prendido. */
  litFill: "fill-streak",
  /** Paradas del degradado del aro (home). */
  gradFrom: "#fbbf24", // amber-400
  gradTo: "#fb923c", // orange-400
  /** Color del resplandor (drop-shadow) del aro prendido. */
  glow: "rgba(251,146,60,0.55)",
} as const;
