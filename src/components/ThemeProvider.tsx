import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useIsoLayoutEffect } from "@/hooks/useIsoLayoutEffect";
import { isGlassMode, isGlassModeCached, useVerseCardConfig } from "@/lib/verse-card-config";
import {
  applyMode,
  applyTheme,
  syncModeArtifacts,
  loadStoredMode,
  loadStoredTheme,
  loadStoredReaderFont,
  loadStoredReaderSize,
  loadStoredVerseLayout,
  loadStoredRedLetters,
  resolveReaderFontStack,
  ensureReaderFontLoaded,
  loadFontFavorites,
  saveFontFavorites,
  toggleFontFavorite,
  loadVersionFavorites,
  saveVersionFavorites,
  toggleVersionFavorite,
  LS_MODE,
  LS_THEME,
  LS_VERSION,
  LS_READER_FONT,
  LS_READER_SIZE,
  LS_READER_LAYOUT,
  LS_RED_LETTERS,
  DEFAULT_READER_FONT,
  DEFAULT_READER_SIZE,
  DEFAULT_VERSE_LAYOUT,
  type ColorMode,
  type ThemeId,
  type ReaderFontId,
  type VerseLayout,
  THEMES,
  READER_FONTS,
  syncThemeColorMeta,
  applyCustomPalette,
  loadCustomPalette,
} from "@/lib/themes";
import { writePrefsCookie, type SsrPrefs } from "@/lib/prefs-cookie";
import {
  DEFAULT_VERSION,
  DEFAULT_LANGUAGE,
  LANGUAGES,
  LS_LANGUAGE,
  VERSION_IDS,
  getVersion,
  defaultVersionFor,
  type BibleVersionId,
  type LanguageId,
} from "@/lib/bible";

// Per-language version memory: manantial.version.<lang>
function lsVersionKey(lang: LanguageId) {
  return `manantial.version.${lang}`;
}
function savedVersionFor(lang: LanguageId): BibleVersionId | null {
  try {
    const s = localStorage.getItem(lsVersionKey(lang));
    return s && (VERSION_IDS as string[]).includes(s) ? (s as BibleVersionId) : null;
  } catch {
    return null;
  }
}

// Font groups: "es" and "en" share one slot ("latin"); each original language is separate.
function fontGroupKey(lang: LanguageId): string {
  if (lang === "es" || lang === "en") return "manantial.reader.font.latin";
  return `manantial.reader.font.${lang}`;
}
function savedFontFor(lang: LanguageId): string | null {
  try {
    return localStorage.getItem(fontGroupKey(lang));
  } catch {
    return null;
  }
}
import {
  CUSTOM_FONTS_EVENT,
  loadCustomFonts,
  registerAllCustomFonts,
  type CustomFont,
} from "@/lib/custom-fonts";
import { useBibleVersionsConfig } from "@/hooks/useBibleVersionsConfig";
import { syncPushBibleVersion } from "@/lib/push-version-sync";

type Ctx = {
  theme: ThemeId;
  mode: ColorMode;
  version: BibleVersionId;
  language: LanguageId;
  readerFont: ReaderFontId;
  readerSize: number;
  verseLayout: VerseLayout;
  redLetters: boolean;
  customFonts: CustomFont[];
  fontFavorites: string[];
  versionFavorites: string[];
  refreshCustomFonts: () => void;
  setTheme: (t: ThemeId) => void;
  setMode: (m: ColorMode) => void;
  setVersion: (v: BibleVersionId) => void;
  setLanguage: (l: LanguageId) => void;
  setReaderFont: (f: ReaderFontId | string) => void;
  setReaderSize: (n: number) => void;
  setVerseLayout: (l: VerseLayout) => void;
  setRedLetters: (on: boolean) => void;
  toggleFontFav: (id: string) => void;
  toggleVersionFav: (id: string) => void;
};

const ThemeCtx = createContext<Ctx | null>(null);

// Aplica el modo guardado en el MONTAJE (hidratación / relanzamiento de la PWA).
// Para modos explícitos ("light"/"dark") re-aplicar es siempre correcto. Para
// "system" NO re-consultamos matchMedia aquí si el script pre-pintado ya corrió
// (dejó data-mode en <html> y la clase .dark resuelta antes del primer frame):
// en iOS ese matchMedia puede dar el esquema equivocado un instante al reabrir
// la PWA y quitaría .dark un frame → tarjetas blancas sobre el fondo oscuro ya
// fijado. Solo re-sincronizamos color-scheme + meta desde la clase existente.
// Los cambios reales del sistema siguen entrando por el listener de matchMedia.
function applyStoredMode(mode: ColorMode) {
  if (typeof document === "undefined") return;
  const prePainted = document.documentElement.hasAttribute("data-mode");
  if (mode === "system" && prePainted) {
    syncModeArtifacts();
  } else {
    applyMode(mode);
  }
}

// Activa la transición suave de colores (.theme-anim en styles.css) solo para un
// cambio hecho por el usuario con la app visible, y la quita al acabar: quitarla
// también fija el color final aunque el navegador hubiera congelado la animación.
let themeAnimTimer: ReturnType<typeof setTimeout> | undefined;
function animateThemeChange() {
  if (typeof document === "undefined" || document.visibilityState !== "visible") return;
  const root = document.documentElement;
  root.classList.add("theme-anim");
  clearTimeout(themeAnimTimer);
  themeAnimTimer = setTimeout(() => root.classList.remove("theme-anim"), 450);
}

// En el SERVIDOR (window no existe) el estado inicial sale de la cookie de
// preferencias (lib/prefs-cookie.ts); en el navegador, de localStorage como
// siempre. Así el HTML del servidor y el primer render del cliente coinciden y
// React no tira la página para reconstruirla («Hydration failed»).
const isServer = typeof window === "undefined";
const ssrPick = <T extends string>(v: string | undefined, ok: (x: string) => boolean, d: T): T =>
  v && ok(v) ? (v as T) : d;

export function ThemeProvider({
  children,
  ssrPrefs,
}: {
  children: ReactNode;
  /** Preferencias leídas de la cookie en SSR (solo se usan en el servidor). */
  ssrPrefs?: SsrPrefs | null;
}) {
  // Inicializar SÍNCRONO desde localStorage (como version/language) para que el
  // primer render ya use el tema elegido y NO parpadee el default "deep-blue"
  // (Manantial) antes de hidratar. En SSR loadStored* devuelve el default sin
  // tocar window.
  const [theme, setThemeState] = useState<ThemeId>(() => {
    if (isServer)
      return ssrPick(
        ssrPrefs?.theme,
        (x) => THEMES.some((t) => t.id === x),
        "deep-blue" as ThemeId,
      );
    try {
      return loadStoredTheme();
    } catch {
      return "deep-blue";
    }
  });
  const [mode, setModeState] = useState<ColorMode>(() => {
    if (isServer)
      return ssrPick(
        ssrPrefs?.mode,
        (x) => ["light", "dark", "system"].includes(x),
        "system" as ColorMode,
      );
    try {
      return loadStoredMode();
    } catch {
      return "system";
    }
  });
  const [version, setVersionState] = useState<BibleVersionId>(() => {
    if (isServer)
      return ssrPick(
        ssrPrefs?.version,
        (x) => (VERSION_IDS as string[]).includes(x),
        DEFAULT_VERSION,
      );
    try {
      const s = localStorage.getItem(LS_VERSION);
      return (s && (VERSION_IDS as string[]).includes(s) ? s : DEFAULT_VERSION) as BibleVersionId;
    } catch {
      return DEFAULT_VERSION;
    }
  });
  const [language, setLanguageState] = useState<LanguageId>(() => {
    if (isServer)
      return ssrPick(
        ssrPrefs?.language,
        (x) => LANGUAGES.some((l) => l.id === x),
        DEFAULT_LANGUAGE as LanguageId,
      );
    try {
      const s = localStorage.getItem(LS_LANGUAGE) as LanguageId | null;
      const valid = LANGUAGES.map((l) => l.id) as string[];
      return (s && valid.includes(s) ? s : DEFAULT_LANGUAGE) as LanguageId;
    } catch {
      return DEFAULT_LANGUAGE;
    }
  });
  const [readerFont, setReaderFontState] = useState<ReaderFontId>(() => {
    if (isServer)
      return ssrPick(
        ssrPrefs?.readerFont,
        (x) => x.startsWith("custom-") || READER_FONTS.some((f) => f.id === x),
        DEFAULT_READER_FONT,
      );
    try {
      return loadStoredReaderFont();
    } catch {
      return DEFAULT_READER_FONT;
    }
  });
  const [readerSize, setReaderSizeState] = useState<number>(DEFAULT_READER_SIZE);
  const [verseLayout, setVerseLayoutState] = useState<VerseLayout>(DEFAULT_VERSE_LAYOUT);
  const [redLetters, setRedLettersState] = useState(true);
  // Síncrono desde localStorage (como readerFont): si arrancara vacío, una
  // fuente personalizada seleccionada se resolvería un instante a la sans por
  // defecto (Manrope) hasta que el efecto de montaje poblara la lista.
  const [customFonts, setCustomFonts] = useState<CustomFont[]>(() => {
    try {
      return loadCustomFonts();
    } catch {
      return [];
    }
  });
  const [fontFavorites, setFontFavorites] = useState<string[]>([]);
  const [versionFavorites, setVersionFavorites] = useState<string[]>([]);

  // Aplica el tema/modo guardados ANTES del primer pintado del cliente (layout
  // effect). Tras hidratar, React puede quitar el data-theme que puso el script
  // pre-pintado; sin esto, quedaba un frame con el tema por defecto (azul
  // "deep-blue" / Manantial) antes de que el useEffect normal lo recorrigiera → parpadeo.
  useIsoLayoutEffect(() => {
    applyCustomPalette(loadCustomPalette()); // tono del tema personalizado
    applyTheme(loadStoredTheme());
    applyStoredMode(loadStoredMode());
  }, []);

  // Copia tema/modo/versión/idioma/fuente a la cookie que lee el servidor
  // (también al montar: así quien ya tenía ajustes guardados los ve bien
  // pintados desde la siguiente carga).
  useEffect(() => {
    writePrefsCookie();
  }, [theme, mode, version, language, readerFont]);

  // Hydrate from localStorage after mount (SSR-safe)
  useEffect(() => {
    const t = loadStoredTheme();
    const m = loadStoredMode();
    const stored = localStorage.getItem(LS_VERSION) as BibleVersionId | null;
    const v: BibleVersionId =
      stored && (VERSION_IDS as string[]).includes(stored) ? stored : DEFAULT_VERSION;
    const storedLang = localStorage.getItem(LS_LANGUAGE) as LanguageId | null;
    const validLangs = LANGUAGES.map((l) => l.id) as string[];
    // Derive language from version when not explicitly stored, so existing
    // users keep their selection without an extra migration.
    const versionLang = getVersion(v)?.language ?? DEFAULT_LANGUAGE;
    const lang: LanguageId =
      storedLang && validLangs.includes(storedLang) ? storedLang : versionLang;
    const fonts = loadCustomFonts();
    const font = loadStoredReaderFont();
    setThemeState(t);
    setModeState(m);
    setVersionState(v);
    setLanguageState(lang);
    setReaderFontState(font);
    setReaderSizeState(loadStoredReaderSize());
    setVerseLayoutState(loadStoredVerseLayout());
    setRedLettersState(loadStoredRedLetters());
    setCustomFonts(fonts);
    setFontFavorites(loadFontFavorites());
    setVersionFavorites(loadVersionFavorites());
    registerAllCustomFonts();
    // Only persist if the user had a valid explicit choice. Do NOT write the
    // fallback DEFAULT_VERSION — that lets DefaultVersionSync apply the admin's
    // configured default for users who have never chosen a version.
    if (stored && v !== stored) localStorage.setItem(LS_VERSION, v);
    if (lang !== storedLang) localStorage.setItem(LS_LANGUAGE, lang);
    // Keep the push subscription's Bible version aligned with what the user
    // reads (covers subscriptions created before bible_version existed).
    void syncPushBibleVersion(v);
    applyTheme(t);
    applyStoredMode(m);
    // Apply reader font as a global CSS variable so all verse displays pick it up
    document.documentElement.style.setProperty(
      "--reader-font",
      resolveReaderFontStack(font, fonts),
    );
    // Fuerza la carga real de la fuente elegida (reintenta las propias (/fonts) si
    // la carga del @font-face del CSS falló en frío).
    void ensureReaderFontLoaded(font, fonts);
  }, []);

  // Listen to system color scheme
  useEffect(() => {
    if (mode !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    // Debounce: al RELANZAR la PWA en iOS, prefers-color-scheme puede oscilar
    // un instante (dispara un cambio espurio a claro y vuelve a oscuro ~300ms
    // después), lo que quitaba `.dark` y hacía parpadear TODA la app en claro.
    // Esperamos a que el valor se ASIENTE y aplicamos el modo resuelto final:
    // una oscilación espuria se colapsa (nunca se pinta el claro) y un cambio
    // real del sistema (ajustes / día-noche) persiste y se aplica igual, solo
    // con un retardo mínimo imperceptible.
    let t: ReturnType<typeof setTimeout> | undefined;
    const handler = () => {
      clearTimeout(t);
      t = setTimeout(() => applyMode("system"), 350);
    };
    mq.addEventListener("change", handler);
    return () => {
      clearTimeout(t);
      mq.removeEventListener("change", handler);
    };
  }, [mode]);

  // Keep custom fonts state in sync with localStorage changes (uploads / removals).
  useEffect(() => {
    const handler = () => setCustomFonts(loadCustomFonts());
    window.addEventListener(CUSTOM_FONTS_EVENT, handler);
    window.addEventListener("storage", handler);
    return () => {
      window.removeEventListener(CUSTOM_FONTS_EVENT, handler);
      window.removeEventListener("storage", handler);
    };
  }, []);

  const setTheme = (t: ThemeId) => {
    setThemeState(t);
    localStorage.setItem(LS_THEME, t);
    animateThemeChange();
    applyTheme(t);
  };
  const setMode = (m: ColorMode) => {
    setModeState(m);
    localStorage.setItem(LS_MODE, m);
    animateThemeChange();
    applyMode(m);
  };
  const setVersion = (v: BibleVersionId) => {
    setVersionState(v);
    localStorage.setItem(LS_VERSION, v);
    void syncPushBibleVersion(v);
    // Keep the language in sync with the chosen version so the language tab
    // always reflects what the reader is showing.
    const lang = getVersion(v)?.language;
    if (lang) {
      // Remember this version as the user's choice for that language.
      localStorage.setItem(lsVersionKey(lang), v);
      if (lang !== language) {
        setLanguageState(lang);
        localStorage.setItem(LS_LANGUAGE, lang);
      }
    }
  };
  const setLanguage = (l: LanguageId) => {
    setLanguageState(l);
    localStorage.setItem(LS_LANGUAGE, l);
    // Restore the user's last version for this language, or fall back to default.
    if (getVersion(version)?.language !== l) {
      const next = savedVersionFor(l) ?? defaultVersionFor(l);
      setVersionState(next);
      localStorage.setItem(LS_VERSION, next);
      void syncPushBibleVersion(next);
    }
    // Restore the user's last font for this language group, or keep current.
    const savedFont = savedFontFor(l);
    if (savedFont && savedFont !== readerFont) {
      setReaderFontState(savedFont as ReaderFontId);
      localStorage.setItem(LS_READER_FONT, savedFont);
      document.documentElement.style.setProperty(
        "--reader-font",
        resolveReaderFontStack(savedFont, customFonts),
      );
      void ensureReaderFontLoaded(savedFont, customFonts);
    }
  };
  const setReaderFont = (f: ReaderFontId | string) => {
    setReaderFontState(f as ReaderFontId);
    localStorage.setItem(LS_READER_FONT, f);
    // Save per language-group so switching back restores this choice.
    localStorage.setItem(fontGroupKey(language), f);
    document.documentElement.style.setProperty(
      "--reader-font",
      resolveReaderFontStack(f, customFonts),
    );
    void ensureReaderFontLoaded(f, customFonts);
  };
  const toggleFontFav = (id: string) => {
    const next = toggleFontFavorite(id, fontFavorites);
    setFontFavorites(next);
    saveFontFavorites(next);
  };
  const toggleVersionFav = (id: string) => {
    const next = toggleVersionFavorite(id, versionFavorites);
    setVersionFavorites(next);
    saveVersionFavorites(next);
  };
  const setReaderSize = (n: number) => {
    setReaderSizeState(n);
    localStorage.setItem(LS_READER_SIZE, String(n));
  };
  const setVerseLayout = (l: VerseLayout) => {
    setVerseLayoutState(l);
    localStorage.setItem(LS_READER_LAYOUT, l);
  };
  const setRedLetters = (on: boolean) => {
    setRedLettersState(on);
    localStorage.setItem(LS_RED_LETTERS, on ? "1" : "0");
  };
  const refreshCustomFonts = () => setCustomFonts(loadCustomFonts());

  return (
    <ThemeCtx.Provider
      value={{
        theme,
        mode,
        version,
        language,
        readerFont,
        readerSize,
        verseLayout,
        redLetters,
        customFonts,
        fontFavorites,
        versionFavorites,
        refreshCustomFonts,
        setTheme,
        setMode,
        setVersion,
        setLanguage,
        setReaderFont,
        setReaderSize,
        setVerseLayout,
        setRedLetters,
        toggleFontFav,
        toggleVersionFav,
      }}
    >
      {children}
    </ThemeCtx.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeCtx);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}

// Modo vidrio (`data-glass` en <html>, ver styles.css): aurora siempre, o el
// tema cuyo fondo de la tarjeta del versículo eligió el admin como «Vidrio».
// El script previo al pintado ya lo pone con la config cacheada; aquí se
// re-aplica antes de pintar (la hidratación podría quitarlo) y se sigue al
// cambiar de tema o al llegar la config fresca del servidor. Debe ir dentro de
// QueryClientProvider y ThemeProvider.
export function GlassModeSync() {
  const { theme } = useTheme();
  const cfg = useVerseCardConfig();
  const bgType = cfg.bgType(theme);
  useIsoLayoutEffect(() => {
    const on = cfg.ready ? isGlassMode(theme, cfg) : isGlassModeCached(theme);
    document.documentElement.toggleAttribute("data-glass", on);
    // La barra de estado sigue al fondo ambiental en vidrio (--chrome-base).
    syncThemeColorMeta();
    // cfg cambia de identidad en cada render; lo que decide es tema + tipo.
  }, [theme, cfg.ready, bgType]);
  return null;
}

// Applies the admin-configured default version for users who have never
// explicitly chosen one, and moves users OFF a version the admin has since
// disabled (the server now refuses those, so leaving the stale choice in
// place would surface errors in the reader). Must be rendered inside both
// QueryClientProvider and ThemeProvider (e.g. as a sibling of <Outlet> in
// __root.tsx).
export function DefaultVersionSync() {
  const { version, setVersion } = useTheme();
  const { availableVersions, defaultVersion, isLoading } = useBibleVersionsConfig();
  const enabledIds = availableVersions.map((v) => v.id).join(",");

  useEffect(() => {
    if (isLoading) return;
    try {
      const stored = localStorage.getItem(LS_VERSION);
      if (!stored) {
        setVersion(defaultVersion);
        return;
      }
    } catch {}
    if (enabledIds && !enabledIds.split(",").includes(version)) {
      setVersion(defaultVersion);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, defaultVersion, version, enabledIds]);

  return null;
}
