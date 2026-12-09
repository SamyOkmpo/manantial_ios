import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// La escala propia de styles.css (@theme: --text-*, --tracking-*). Sin esto,
// tailwind-merge toma `text-caption` por un COLOR y lo borra al juntarlo con
// `text-primary` (el texto perdía su tamaño).
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        "micro",
        "2xs",
        "caption",
        "label",
        "footnote",
        "body-sm",
        "callout",
        "body",
        "headline",
      ],
      tracking: ["label", "eyebrow", "eyebrow-wide"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Wraps a scripture quote in «» unless the stored text already carries its own
 * quotes (admins paste verses both ways), so they never double up.
 */
export function quoteScripture(text: string): string {
  const t = text
    .trim()
    .replace(/^["“]+|["”]+$/g, "")
    .trim();
  return t.startsWith("«") ? t : `«${t}»`;
}

/** Plain-text version of content that may be rich HTML (for card excerpts). */
export function richTextToPlain(content: string | null | undefined): string {
  if (!content) return "";
  if (!content.startsWith("<")) return content;
  return content
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Defense-in-depth for rendering stored rich HTML: drops script/style/iframe
 * blocks, inline event handlers and javascript: URLs. The content is authored
 * by trusted admins through the in-app editor, so this only guards against
 * accidents (pasted markup), not determined attackers.
 */
export function sanitizeRichHtml(html: string): string {
  return html
    .replace(/<\s*(script|style|iframe|object|embed)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|style|iframe|object|embed)[^>]*\/?>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["']?)\s*javascript:[^"'\s>]*\2/gi, "");
}
