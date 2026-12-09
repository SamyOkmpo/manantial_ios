import {
  BookHeart,
  BookOpen,
  Headphones,
  MessageCircle,
  Users,
  CalendarCheck,
  Droplets,
  Flame,
  Heart,
  Highlighter,
  Library,
  Moon,
  PenLine,
  Sparkles,
  Star,
  Sunrise,
  Trophy,
} from "lucide-react";
import type { AchievementIconKey } from "@/lib/achievements";

/** Icono de línea de cada logro (clave → componente). Lo usan Constancia y el
 *  perfil público: una sola tabla. */
export const ACHIEVEMENT_ICONS: Record<AchievementIconKey, typeof BookOpen> = {
  sparkles: Sparkles,
  flame: Flame,
  trophy: Trophy,
  book: BookOpen,
  library: Library,
  droplets: Droplets,
  highlighter: Highlighter,
  pen: PenLine,
  star: Star,
  heart: Heart,
  sunrise: Sunrise,
  moon: Moon,
  calendar: CalendarCheck,
  bookHeart: BookHeart,
  headphones: Headphones,
  users: Users,
  message: MessageCircle,
};
