import { voiceQuality, type VoiceQuality } from "@/hooks/useChapterSpeech";

/** "es-MX" → "México" (vacío si no se puede resolver). */
export function regionName(lang: string): string {
  const region = lang.split(/[-_]/)[1];
  if (!region) return "";
  try {
    return new Intl.DisplayNames(["es"], { type: "region" }).of(region.toUpperCase()) ?? region;
  } catch {
    return region;
  }
}

/** Variante que el sistema codifica en el voiceURI (iOS: compact/enhanced/premium/siri). */
export function uriVariant(v: SpeechSynthesisVoice): string {
  const uri = v.voiceURI.toLowerCase();
  if (uri.includes("premium")) return "Superior";
  if (uri.includes("enhanced")) return "Mejorada";
  if (uri.includes("siri")) return "Siri";
  if (uri.includes("compact")) return "Compacta";
  if (!v.localService) return "Con internet";
  return "";
}

/** Calidad tal como se muestra en la etiqueta de cada voz. */
export function qualityBadge(v: SpeechSynthesisVoice): { text: string; q: VoiceQuality } {
  const q = voiceQuality(v);
  const text =
    q === "premium"
      ? "Superior"
      : q === "enhanced"
        ? "Mejorada"
        : q === "online"
          ? "Con internet"
          : q === "basic"
            ? "Básica"
            : uriVariant(v) === "Compacta"
              ? "Compacta"
              : "Estándar";
  return { text, q };
}

/** El nombre sin la calidad que iOS a veces le pega («Paulina (mejorada)»). */
export function cleanName(v: SpeechSynthesisVoice): string {
  return v.name.replace(/\s*\((premium|superior|enhanced|mejorada?)\)\s*$/i, "").trim() || v.name;
}

/**
 * Etiqueta corta para la fila «Voz» de la hoja: nombre y país; la calidad solo
 * si hay otra voz con el mismo nombre y país (Paulina Mejorada / Compacta).
 */
export function buildVoiceLabels(voices: SpeechSynthesisVoice[]): Map<string, string> {
  const multiRegion = new Set(voices.map((v) => v.lang.toLowerCase())).size > 1;
  const base = (v: SpeechSynthesisVoice) => {
    const region = multiRegion ? regionName(v.lang) : "";
    return region ? `${cleanName(v)} · ${region}` : cleanName(v);
  };
  const out = new Map<string, string>();
  for (const v of voices) {
    const b = base(v);
    const twins = voices.filter((x) => base(x) === b).length > 1;
    out.set(v.voiceURI, twins ? `${b} · ${qualityBadge(v).text}` : b);
  }
  return out;
}
