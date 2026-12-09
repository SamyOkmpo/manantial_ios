import { GlyphIcon } from "@/components/streak/GlyphIcon";
import { ACHIEVEMENT_ICONS } from "@/components/streak/achievement-icons";
import { MILESTONES, READING_ACHIEVEMENTS } from "@/lib/achievements";

const MILESTONE_EMOJI: Record<string, string> = Object.fromEntries(
  MILESTONES.map((m) => [m.id, m.emoji]),
);
const READING_ICON = Object.fromEntries(READING_ACHIEVEMENTS.map((a) => [a.id, a.icon]));

/** El icono PROPIO de un logro o hito por su id (antes, fuera de Constancia,
 *  todos los logros de lectura salían con un trofeo). */
export function AchievementGlyph({
  id,
  size = 22,
  className,
}: {
  id: string;
  size?: number;
  className?: string;
}) {
  const emoji = MILESTONE_EMOJI[id];
  if (emoji) return <GlyphIcon emoji={emoji} size={size} className={className} />;
  const Icon = ACHIEVEMENT_ICONS[READING_ICON[id] ?? "trophy"];
  return <Icon size={size} strokeWidth={1.8} className={className} />;
}
