import type { ComponentType } from "react";
import {
  Sparkles,
  BookOpen,
  Crown,
  Droplet,
  Flame,
  Footprints,
  HandHeart,
  Heart,
  Highlighter,
  Leaf,
  LeafyGreen,
  Library,
  Moon,
  Mountain,
  Music,
  PenLine,
  Sprout,
  Star,
  Sun,
  Sunrise,
  TreeDeciduous,
  TreePine,
  Trophy,
  Waves,
} from "lucide-react";

// Los hitos de racha, los retos del mes y los logros guardan un EMOJI en sus
// datos (ids estables; el emoji se sigue usando en el texto y la imagen que se
// comparten). En pantalla ya no se pinta el emoji (nov. 2026): cada sistema lo
// dibuja distinto y chocaba con los iconos de línea del resto de la app. Aquí
// se traduce a un icono de la misma familia. Emoji nuevo en los datos →
// añadirlo a este mapa (si falta, se pinta el emoji tal cual, no se rompe).

type Icon = ComponentType<{ className?: string; strokeWidth?: number; size?: number }>;

const MAP: Record<string, Icon> = {
  "🌱": Sprout,
  "🌿": Leaf,
  "🍃": Leaf,
  "🍂": LeafyGreen,
  "🔥": Flame,
  "🌊": Waves,
  "⛰️": Mountain,
  "🌙": Moon,
  "🚶": Footprints,
  "🌳": TreeDeciduous,
  "🌲": TreePine,
  "💧": Droplet,
  "💛": Heart,
  "👑": Crown,
  "📖": BookOpen,
  "🌅": Sunrise,
  "☀️": Sun,
  "🙏": HandHeart,
  "⭐": Star,
  "🖍️": Highlighter,
  "✍️": PenLine,
  "🎶": Music,
  "📚": Library,
  "🏆": Trophy,
  "🌟": Sparkles,
};

const strip = (e: string) => e.replace(/️/g, "");
const BY_BARE = Object.fromEntries(Object.entries(MAP).map(([k, v]) => [strip(k), v]));

export function GlyphIcon({
  emoji,
  size = 18,
  className,
  strokeWidth = 1.8,
}: {
  emoji: string | null | undefined;
  size?: number;
  className?: string;
  strokeWidth?: number;
}) {
  const Icon = emoji ? BY_BARE[strip(emoji)] : Trophy;
  if (!Icon) return <span aria-hidden="true">{emoji}</span>;
  return (
    <Icon
      aria-hidden="true"
      size={size}
      strokeWidth={strokeWidth}
      className={"inline-block shrink-0 " + (className ?? "")}
    />
  );
}
