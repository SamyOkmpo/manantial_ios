import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { LS_MODE, LS_READER_FONT, LS_THEME, LS_VERSION } from "@/lib/themes";
import { LS_LANGUAGE } from "@/lib/bible";

// Preferencias de presentación en una COOKIE además de localStorage, para que
// el servidor pinte la página ya con el tema, el modo, la versión, el idioma y
// la fuente del lector de cada quien.
//
// Antes el servidor pintaba siempre los valores de fábrica (Manantial, VBL…) y
// el navegador arrancaba con los guardados: React veía que no coincidían
// («Hydration failed») y TIRABA el HTML del servidor para reconstruir la
// página entera en el cliente (Inicio, lector, Perfil, Buscar). Costaba el
// doble de trabajo al arrancar y se veía un instante «VBL» / el azul por
// defecto antes de cambiar.
//
// localStorage sigue siendo la fuente de verdad en el navegador; la cookie es
// una copia que ThemeProvider reescribe al montar y en cada cambio. El HTML de
// las páginas NO se cachea en el edge (solo algunas server fns, ver server.ts):
// si algún día se cachea, tendría que variar por esta cookie.

export const PREFS_COOKIE = "mn_prefs";

export type SsrPrefs = {
  theme?: string;
  mode?: string;
  version?: string;
  language?: string;
  readerFont?: string;
};

const MAX_LEN = 64;
const clean = (v: unknown) =>
  typeof v === "string" && v.length > 0 && v.length <= MAX_LEN && /^[\w.-]+$/.test(v)
    ? v
    : undefined;

export function parsePrefs(raw: string | undefined | null): SsrPrefs | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(decodeURIComponent(raw)) as Record<string, unknown>;
    return {
      theme: clean(o.t),
      mode: clean(o.m),
      version: clean(o.v),
      language: clean(o.l),
      readerFont: clean(o.f),
    };
  } catch {
    return null;
  }
}

/** Copia las preferencias guardadas (localStorage) a la cookie. */
export function writePrefsCookie(): void {
  if (typeof document === "undefined") return;
  try {
    const get = (k: string) => localStorage.getItem(k) ?? undefined;
    const value = encodeURIComponent(
      JSON.stringify({
        t: get(LS_THEME),
        m: get(LS_MODE),
        v: get(LS_VERSION),
        l: get(LS_LANGUAGE),
        f: get(LS_READER_FONT),
      }),
    );
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${PREFS_COOKIE}=${value}; Max-Age=31536000; Path=/; SameSite=Lax${secure}`;
  } catch {
    /* almacenamiento o cookies no disponibles: el servidor pinta los de fábrica */
  }
}

/** En el servidor lee la cookie de la petición; en el navegador no hace nada
 *  (ahí manda localStorage, y el loader raíz no debe esperar a nada). */
export const readSsrPrefs = createIsomorphicFn()
  .server((): SsrPrefs | null => parsePrefs(getCookie(PREFS_COOKIE)))
  .client((): SsrPrefs | null => null);
