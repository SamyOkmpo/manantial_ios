// ── Pestañas de lectura ────────────────────────────────────────────────────
// Varias ubicaciones de lectura abiertas a la vez (estilo Logos), conmutables
// desde el lector. Cada pestaña recuerda DÓNDE quedó el usuario —libro,
// capítulo, versículo y posición de scroll— junto con una miniatura FIEL de esa
// pantalla: el HTML ya renderizado de la columna de lectura, con TODAS sus
// marcas (resaltados, favoritos, notas, notas al pie, versalitas, poesía). Así
// el preview refleja los cambios del texto de esa pestaña sin volver a pedir
// datos (importante: las versiones API.Bible cobran cada llamada de capítulo).
//
// Persistencia local con el mismo patrón que `manantial.lastRead`
// (localStorage, tolerante a modo privado). Las POSICIONES (ligeras) y las
// MINIATURAS (hasta cientos de KB de HTML cada una) van en claves separadas:
// antes iban juntas y, al llenarse la cuota de localStorage (compartida con la
// caché offline), fallaba el guardado ENTERO en silencio y se perdía dónde iba
// cada pestaña. Ahora la posición se guarda siempre y al momento; las
// miniaturas, solo cuando cambian, en un momento ocioso y recortando las más
// viejas si no caben. La sincronización entre
// dispositivos es una fase posterior, análoga a `reading_position`.

export type TabPreviewLine = { v: number; t: string };

export type TabPreview = {
  /** HTML de la columna de lectura ya renderizada (con resaltados/notas/etc.). */
  html: string | null;
  /** Ancho total del lector en px (incluye el margen lateral) — base de escala. */
  width: number;
  /** Margen horizontal del lector en px, para no re-romper las líneas. */
  padX: number;
  fontSize: number;
  fontFamily: string;
  /** Interlineado del lector (px) — fidelidad vertical de la miniatura. */
  lineHeight: string;
  /** Fondo del lector: los resaltados se pre-mezclan contra él. */
  bg: string;
  /** Color de texto del lector cuando se capturó (respeta el tema de entonces). */
  fg: string;
  /** Encabezado de sección visible en el punto de lectura, si lo hay. */
  heading: string | null;
  /** Recorte de texto plano como respaldo si el HTML no está disponible. */
  lines: TabPreviewLine[];
  /**
   * `html` es solo la VENTANA visible (los bloques que se veían, no el capítulo
   * entero) y esto es cuánto (px, sin escalar) queda por encima del borde
   * superior de lo que se veía. Sin él (miniaturas viejas), `html` es el
   * capítulo entero y se coloca con `scrollRatio`.
   */
  offsetY?: number;
  /**
   * Formato "pantalla exacta" (el conmutador amplía la tarjeta hasta la
   * pantalla al píxel): tamaño del viewport al capturar, x/ancho de la columna
   * de texto y la y (en el viewport) del primer bloque de `html`.
   */
  vw?: number;
  vh?: number;
  x?: number;
  cw?: number;
  y0?: number;
};

export type ReadingTab = {
  id: string;
  version: string;
  book: string;
  chapter: number;
  verse: number | null;
  /** Referencia donde quedó (p. ej. "Job 1:20"). */
  ref: string | null;
  /** Posición de scroll dentro del capítulo, 0..1 (respaldo). */
  scrollRatio: number;
  /**
   * Ancla PRECISA de restauración: primer versículo visible bajo la cabecera y
   * el desfase en px de su borde superior respecto a la línea de la cabecera.
   * Restaurar por ancla (no por ratio) cae EXACTO en el mismo versículo aunque
   * cambie la altura del texto (fuentes, marcas), sin saltos.
   */
  anchorV?: number | null;
  anchorOffset?: number;
  preview: TabPreview | null;
  updatedAt: number;
  /**
   * Pestaña "de consulta": la abrió un SALTO (referencia, favorito, búsqueda…)
   * y aún no se ha seguido leyendo en ella. Los saltos siguientes la REUTILIZAN
   * en vez de abrir otra (así las pestañas no se multiplican). Al avanzar de
   * capítulo en ella pasa a ser una pestaña normal.
   */
  jump?: boolean;
  /** Pestaña desde la que se saltó (destino de "Volver"). */
  jumpFrom?: string | null;
  /** Nombre puesto por el usuario ("Estudio de Romanos"). Se conserva al
   *  seguir leyendo en la pestaña. */
  title?: string | null;
  /** Fijada por el usuario: va primero en el conmutador y el tope (MAX_TABS)
   *  nunca la cierra sola. */
  pinned?: boolean;
};

export type TabsState = {
  tabs: ReadingTab[];
  activeId: string | null;
  /** Momento (ms) del último cambio LOCAL: con él se decide qué copia gana al
   *  sincronizar con la cuenta (`reading-tabs-sync.ts`). */
  rev?: number;
};
export type ReadingLocation = {
  version: string;
  book: string;
  chapter: number;
  verse?: number | null;
};

/** Color de fondo REAL de la página (tema actual). En modo vidrio el `<body>`
 *  es transparente (el color base lo pone el `<html>`): leer solo el body daba
 *  `rgba(0, 0, 0, 0)` y el conmutador de pestañas —y sus miniaturas— salían
 *  transparentes, dejando ver el lector detrás. */
export function pageBackgroundColor(): string {
  if (typeof document === "undefined") return "";
  const c = getComputedStyle(document.body).backgroundColor;
  if (c && c !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(c)) return c;
  // En vidrio el <body> es transparente. NO se lee el fondo de <html>: lo tiñe
  // la barra de estado (fondo ambiental arriba, oscurecido con una hoja
  // abierta — ver «Barra de estado» en styles.css). El color de la página es
  // --background (ya resuelto en el valor calculado de la variable).
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--background").trim();
  return bg || "var(--background)";
}

const KEY = "manantial.readingTabs";
/** Formato antiguo: TODAS las miniaturas en una sola clave (se migra al arrancar). */
const PREVIEWS_KEY = "manantial.readingTabs.previews";
/** Una clave POR pestaña (nov. 2026): al capturar se escribe solo la miniatura
 *  que cambió. Con una sola clave, cada pausa al leer reescribía las de TODAS
 *  las pestañas (~400 K caracteres con 12) y el lector daba un tirón que crecía
 *  con cada pestaña abierta. */
const PREVIEW_PREFIX = "manantial.readingTabs.preview.";
export const MAX_TABS = 12;
/** Largo máximo del nombre propio de una pestaña. */
export const MAX_TITLE = 40;
export const MAX_PREVIEW_LINES = 16;
/** Por encima de esto el HTML no se guarda (capítulos enormes) y se usa el
 *  respaldo de texto plano; evita inflar localStorage. */
export const MAX_PREVIEW_HTML = 220_000;
/** Tope TOTAL (caracteres) de las miniaturas en localStorage. La cuota del
 *  origen (~5 MB en Safari) la comparten la sesión de Supabase, la caché offline
 *  y las colas: antes las miniaturas ocupaban todo lo que cupiera y, con el
 *  almacenamiento lleno, supabase-js no podía guardar el token renovado (el
 *  servidor ya lo había rotado) → el siguiente refresh presentaba el viejo, se
 *  revocaba la sesión y la cuenta «se cerraba sola». Por encima del tope, las
 *  pestañas menos recientes guardan solo el texto plano (`lines`), sin HTML. */
export const PREVIEWS_BUDGET = 400_000;

const EMPTY: TabsState = { tabs: [], activeId: null };

let state: TabsState = EMPTY;
let hydrated = false;
/** "+" en el conmutador pidió una pestaña nueva: la crea el próximo capítulo. */
let pendingNewTab = false;
/** Última pestaña cerrada, para "Deshacer" (se pierde al cerrar otra). */
let lastClosed: { tab: ReadingTab; index: number; wasActive: boolean } | null = null;
/** Pestaña descartada por tope (MAX_TABS) en el último openTab, para avisar. */
let lastCapacityDrop: ReadingTab | null = null;
const listeners = new Set<() => void>();

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function isValidTab(t: unknown): t is ReadingTab {
  const o = t as ReadingTab;
  return (
    !!o &&
    typeof o.id === "string" &&
    typeof o.version === "string" &&
    typeof o.book === "string" &&
    typeof o.chapter === "number"
  );
}

function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  let raw: string | null;
  let rawPreviews: string | null;
  try {
    raw = localStorage.getItem(KEY);
    rawPreviews = localStorage.getItem(PREVIEWS_KEY);
  } catch {
    // Storage inaccesible: se sigue en memoria, pero SIN guardar encima: si el
    // fallo era pasajero, el primer guardado borraba las pestañas guardadas.
    readFailed = true;
    return;
  }
  try {
    // Instalaciones con el almacenamiento ya lleno por las miniaturas: se
    // recortan al arrancar para liberar sitio cuanto antes.
    if (rawPreviews && rawPreviews.length > PREVIEWS_BUDGET) overBudget = true;
    if (!raw) {
      if (rawPreviews) localStorage.removeItem(PREVIEWS_KEY);
      return;
    }
    const parsed = JSON.parse(raw) as TabsState;
    if (!parsed || !Array.isArray(parsed.tabs)) return;
    let previews: Record<string, TabPreview> = {};
    try {
      previews = JSON.parse(rawPreviews ?? "{}") ?? {};
    } catch {
      previews = {};
    }
    // Formato de una clave por pestaña.
    for (const t of parsed.tabs) {
      if (!t || typeof (t as ReadingTab).id !== "string" || previews[t.id]) continue;
      try {
        const one = localStorage.getItem(PREVIEW_PREFIX + t.id);
        if (one) previews[t.id] = JSON.parse(one) as TabPreview;
      } catch {
        /* miniatura dañada: se regenera al volver a la pestaña */
      }
    }
    const tabs = parsed.tabs.filter(isValidTab).map((t) => ({
      ...t,
      verse: t.verse ?? null,
      ref: t.ref ?? null,
      scrollRatio: typeof t.scrollRatio === "number" ? t.scrollRatio : 0,
      anchorV: typeof t.anchorV === "number" ? t.anchorV : null,
      anchorOffset: typeof t.anchorOffset === "number" ? t.anchorOffset : 0,
      // `t.preview`: formato antiguo (todo en una clave); se migra al guardar.
      preview: previews[t.id] ?? t.preview ?? null,
    }));
    // Formato antiguo: las miniaturas venían dentro de KEY; pasarlas a su clave
    // en el próximo guardado (si no, el primer guardado ligero las borraría).
    if (parsed.tabs.some((t) => t && (t as ReadingTab).preview)) legacyPreviews = true;
    let activeId = parsed.activeId ?? null;
    if (activeId && !tabs.some((t) => t.id === activeId)) activeId = tabs[0]?.id ?? null;
    state = { tabs, activeId, rev: typeof parsed.rev === "number" ? parsed.rev : 0 };
    // Lo leído ya está guardado: no se reescribe hasta que cambie.
    for (const t of tabs) if (t.preview) written.set(t.id, t.preview);
    if (rawPreviews) {
      // Migración desde la clave única: una clave por pestaña y fuera la vieja.
      written.clear();
      persistPreviews();
      try {
        localStorage.removeItem(PREVIEWS_KEY);
      } catch {
        /* ignore */
      }
    } else if (overBudget) persistPreviews();
  } catch {
    /* respaldo corrupto — se empieza en limpio */
  }
}

/** Recorta al arrancar la app las miniaturas que se pasen de `PREVIEWS_BUDGET`
 *  (sin esperar a abrir el lector), para que la sesión pueda guardarse. */
export function compactStoredPreviews(): void {
  hydrate();
}

function persist(previewsChanged: boolean) {
  if (typeof window === "undefined" || readFailed) return;
  try {
    // Sin miniaturas: unos cientos de bytes por pestaña, cabe siempre.
    const light: TabsState = {
      activeId: state.activeId,
      rev: state.rev ?? 0,
      tabs: state.tabs.map((t) => ({ ...t, preview: null })),
    };
    localStorage.setItem(KEY, JSON.stringify(light));
  } catch {
    /* modo privado / cuota — la app sigue funcionando en memoria */
  }
  if (previewsChanged || legacyPreviews) {
    legacyPreviews = false;
    schedulePreviewsPersist();
  }
}

// Las miniaturas se vuelcan en un momento ocioso (no en mitad de un gesto) y
// agrupadas: varios cambios seguidos = una sola escritura.
let previewsTimer: ReturnType<typeof setTimeout> | null = null;
let legacyPreviews = false;
let overBudget = false;
let readFailed = false;
function schedulePreviewsPersist() {
  if (previewsTimer) return;
  previewsTimer = setTimeout(() => {
    const run = () => {
      previewsTimer = null;
      // Con el conmutador abierto, después: escribir ~400 K caracteres en
      // localStorage bloquea el hilo principal y, sin requestIdleCallback
      // (Safari), caía justo al empezar a deslizar la cuadrícula.
      if (switcherOpen) schedulePreviewsPersist();
      else persistPreviews();
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void) => number })
      .requestIdleCallback;
    if (ric) ric(run);
    else run();
  }, 600);
}
/** Miniatura guardada de cada pestaña (por identidad) y su tamaño: solo se
 *  escribe la clave de la que cambió. */
const written = new Map<string, TabPreview>();
const writtenSize = new Map<string, number>();

function persistPreviews() {
  overBudget = false;
  const ids = new Set(state.tabs.map((t) => t.id));
  // Claves de pestañas cerradas (o de una miniatura que se borró).
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k?.startsWith(PREVIEW_PREFIX)) continue;
      const id = k.slice(PREVIEW_PREFIX.length);
      const t = state.tabs.find((x) => x.id === id);
      if (!ids.has(id) || !t?.preview) {
        localStorage.removeItem(k);
        written.delete(id);
        writtenSize.delete(id);
      }
    }
  } catch {
    /* storage inaccesible */
  }
  // De la más reciente a la más vieja: las que no caben en PREVIEWS_BUDGET se
  // guardan sin HTML (solo texto plano), y si ni así, sin miniatura (se
  // regeneran al volver a esa pestaña).
  const withPreview = state.tabs.filter((t) => t.preview).sort((a, b) => b.updatedAt - a.updatedAt);
  let used = 0;
  for (const t of withPreview) {
    let p = t.preview!;
    const unchanged = written.get(t.id) === p;
    let size = unchanged ? (writtenSize.get(t.id) ?? 0) : JSON.stringify(p).length;
    if (used + size > PREVIEWS_BUDGET && p.html) {
      p = { ...p, html: null };
      size = JSON.stringify(p).length;
    }
    if (written.get(t.id) === p) {
      used += size;
      continue;
    }
    try {
      localStorage.setItem(PREVIEW_PREFIX + t.id, JSON.stringify(p));
      written.set(t.id, p);
      writtenSize.set(t.id, size);
      used += size;
    } catch {
      // Cuota: esta pestaña se queda sin miniatura guardada.
      try {
        localStorage.removeItem(PREVIEW_PREFIX + t.id);
      } catch {
        /* ignore */
      }
      written.delete(t.id);
      writtenSize.delete(t.id);
    }
  }
}

function setState(next: TabsState, rev?: number) {
  const previewsChanged =
    next.tabs.length !== state.tabs.length ||
    next.tabs.some((t, i) => t.id !== state.tabs[i]?.id || t.preview !== state.tabs[i]?.preview);
  // Cambiar SOLO la miniatura no es un cambio que sincronizar (no viaja).
  const onlyPreviews =
    next.activeId === state.activeId &&
    next.tabs.length === state.tabs.length &&
    next.tabs.every((t, i) => {
      const o = state.tabs[i];
      return o && o.id === t.id && sameButPreview(o, t);
    });
  // Siempre creciente: tras adoptar la copia de un dispositivo con el reloj
  // adelantado, un cambio local con Date.now() quedaría "más viejo" y no subiría.
  const prevRev = state.rev ?? 0;
  state = { ...next, rev: rev ?? (onlyPreviews ? prevRev : Math.max(Date.now(), prevRev + 1)) };
  persist(previewsChanged);
  listeners.forEach((l) => l());
}

function sameButPreview(a: ReadingTab, b: ReadingTab): boolean {
  for (const k of Object.keys({ ...a, ...b }) as (keyof ReadingTab)[]) {
    if (k === "preview" || k === "updatedAt") continue;
    if (a[k] !== b[k]) return false;
  }
  return true;
}

// ── Sincronización con la cuenta (la lógica de red vive en reading-tabs-sync) ─

/** Pestaña tal como viaja a la cuenta: sin miniatura (pesa y se regenera). */
export function toSyncedTab(t: ReadingTab): ReadingTab {
  return { ...t, preview: null };
}

/** Saneado de lo que llega de la cuenta (o de otra versión de la app). */
function fromSyncedTabs(raw: unknown): ReadingTab[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isValidTab).map((t) => ({
    ...t,
    verse: typeof t.verse === "number" ? t.verse : null,
    ref: typeof t.ref === "string" ? t.ref : null,
    scrollRatio: typeof t.scrollRatio === "number" ? t.scrollRatio : 0,
    anchorV: typeof t.anchorV === "number" ? t.anchorV : null,
    anchorOffset: typeof t.anchorOffset === "number" ? t.anchorOffset : 0,
    updatedAt: typeof t.updatedAt === "number" ? t.updatedAt : 0,
    preview: null,
  }));
}

/** Recorta a MAX_TABS: se quedan las fijadas y las más recientes, en su orden. */
function capTabs(tabs: ReadingTab[], keepId: string | null): ReadingTab[] {
  if (tabs.length <= MAX_TABS) return tabs;
  const ranked = [...tabs].sort(
    (a, b) =>
      Number(b.id === keepId) - Number(a.id === keepId) ||
      Number(!!b.pinned) - Number(!!a.pinned) ||
      b.updatedAt - a.updatedAt,
  );
  const keep = new Set(ranked.slice(0, MAX_TABS).map((t) => t.id));
  return tabs.filter((t) => keep.has(t.id));
}

/**
 * Aplica las pestañas guardadas en la cuenta.
 * - `mode: "replace"`: la copia de la cuenta es más nueva; manda ella, salvo la
 *   pestaña ACTIVA de este dispositivo si el lector la tiene en pantalla
 *   (`readerOpen`: cambiarla lo descolocaría y el lector la volvería a mover) y
 *   las pestañas abiertas aquí después de `keepNewerThan` (la última
 *   sincronización), que la otra copia aún no conocía.
 * - `mode: "union"`: primera sincronización de este dispositivo con la cuenta:
 *   se juntan ambas (sin duplicar el mismo capítulo), nada se pierde.
 * Devuelve true si el resultado difiere de la copia remota (hay que subirlo).
 */
export function applyRemoteTabs(
  remote: { tabs: unknown; activeId: string | null; rev: number },
  mode: "replace" | "union",
  keepNewerThan = 0,
  readerOpen = false,
): boolean {
  hydrate();
  const remoteTabs = fromSyncedTabs(remote.tabs);
  const localById = new Map(state.tabs.map((t) => [t.id, t]));
  const localActive = state.tabs.find((t) => t.id === state.activeId) ?? null;
  const loc = (t: ReadingTab) => `${t.version}|${t.book}|${t.chapter}`;

  // Las miniaturas son locales: se conservan para las pestañas que siguen.
  let keptLocalNewer = false;
  let merged = remoteTabs.map((t) => {
    const mine = localById.get(t.id);
    // La activa: si está en pantalla, la de aquí; si no, la más reciente.
    if (mine && mine.id === localActive?.id && (readerOpen || mine.updatedAt >= t.updatedAt)) {
      if (mine.updatedAt > t.updatedAt) keptLocalNewer = true;
      return mine;
    }
    return mine?.preview && loc(mine) === loc(t) ? { ...t, preview: mine.preview } : t;
  });
  const have = new Set(merged.map((t) => t.id));
  const haveLoc = new Set(merged.map(loc));
  const extra = state.tabs.filter((t) => {
    if (have.has(t.id)) return false;
    if (t.id === localActive?.id) return true;
    if (mode === "union") return !haveLoc.has(loc(t));
    return t.updatedAt > keepNewerThan;
  });
  merged = [...merged, ...extra];
  merged = [...merged.filter((t) => t.pinned), ...merged.filter((t) => !t.pinned)];

  let activeId = localActive && merged.some((t) => t.id === localActive.id) ? localActive.id : null;
  if (!activeId) {
    activeId = merged.some((t) => t.id === remote.activeId)
      ? remote.activeId
      : (merged[0]?.id ?? null);
  }
  merged = capTabs(merged, activeId);

  const differs = extra.length > 0 || keptLocalNewer || merged.length !== remoteTabs.length;
  // Lo que llega de la cuenta conserva su rev (no es un cambio local nuevo);
  // si hubo que añadir algo de aquí, es un cambio que subir.
  setState({ tabs: merged, activeId }, differs ? Math.max(Date.now(), remote.rev + 1) : remote.rev);
  return differs;
}

/** `verse` con el que volver a una pestaña: solo si no tiene posición guardada.
 *  Con ancla, el lector la restaura; pasar el versículo del salto original
 *  tendría prioridad y deslizaría el texto hasta él. */
export function resumeVerse(tab: ReadingTab): number | undefined {
  return tab.anchorV != null ? undefined : (tab.verse ?? undefined);
}

// ── API para useSyncExternalStore ──────────────────────────────────────────
// Otra pestaña del navegador tocó el almacén: re-hidrata y notifica. UN solo
// oyente para todos los suscriptores: antes cada uno ponía el suyo y, con N
// componentes suscritos, un cambio re-hidrataba N veces y avisaba N×N.
function onStorage(e: StorageEvent) {
  if (e.key !== KEY && e.key !== PREVIEWS_KEY) return;
  hydrated = false;
  hydrate();
  listeners.forEach((l) => l());
}

export function subscribe(cb: () => void): () => void {
  hydrate();
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(cb);
  if (state !== EMPTY) cb();
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

export function getSnapshot(): TabsState {
  return state;
}

export function getServerSnapshot(): TabsState {
  return EMPTY;
}

// ── Mutadores ───────────────────────────────────────────────────────────────

function sameLocation(t: ReadingTab, loc: ReadingLocation): boolean {
  return t.version === loc.version && t.book === loc.book && t.chapter === loc.chapter;
}

/**
 * El usuario navegó dentro del lector: la pestaña activa "sigue" a esa
 * ubicación (como una pestaña de navegador al cambiar de página). Si no hay
 * ninguna activa todavía, crea la primera.
 */
export function syncActiveLocation(loc: ReadingLocation): void {
  hydrate();
  const active = state.tabs.find((t) => t.id === state.activeId);
  if (!active) {
    openTab(loc);
    return;
  }
  const moved = !sameLocation(active, loc);
  // Seguir leyendo (otro libro/capítulo) convierte la pestaña de consulta en
  // normal. Un cambio SOLO de versión no cuenta: es el mismo sitio.
  const advanced = active.book !== loc.book || active.chapter !== loc.chapter;
  const tabs = state.tabs.map((t) =>
    t.id === active.id
      ? {
          ...t,
          jump: advanced ? false : t.jump,
          version: loc.version,
          book: loc.book,
          chapter: loc.chapter,
          verse: loc.verse ?? null,
          // Al cambiar de capítulo la miniatura y el scroll anteriores ya no
          // valen; se repueblan cuando el nuevo capítulo se asienta.
          ref: moved ? null : t.ref,
          scrollRatio: moved ? 0 : t.scrollRatio,
          anchorV: moved ? null : t.anchorV,
          anchorOffset: moved ? 0 : t.anchorOffset,
          preview: moved ? null : t.preview,
          updatedAt: Date.now(),
        }
      : t,
  );
  setState({ ...state, tabs });
}

/** Mezcla campos de snapshot (scroll, ref, miniatura) en la pestaña activa. */
export function updateActiveSnapshot(
  patch: Partial<Pick<ReadingTab, "scrollRatio" | "ref" | "preview" | "anchorV" | "anchorOffset">>,
): void {
  const active = state.tabs.find((t) => t.id === state.activeId);
  if (!active) return;
  const tabs = state.tabs.map((t) =>
    t.id === active.id ? { ...t, ...patch, updatedAt: Date.now() } : t,
  );
  setState({ ...state, tabs });
}

/** Abre una pestaña nueva en `loc` y la deja activa. */
export function openTab(loc: ReadingLocation): ReadingTab {
  hydrate();
  const tab: ReadingTab = {
    id: makeId(),
    version: loc.version,
    book: loc.book,
    chapter: loc.chapter,
    verse: loc.verse ?? null,
    ref: null,
    scrollRatio: 0,
    anchorV: null,
    anchorOffset: 0,
    preview: null,
    updatedAt: Date.now(),
  };
  const withNew = [...state.tabs, tab];
  // Al superar el tope se descarta la pestaña MENOS RECIENTE (por updatedAt), no
  // "la primera del array": así nunca se pierde una lectura reciente en silencio.
  // Se recuerda la descartada para poder avisar al usuario.
  lastCapacityDrop = null;
  let tabs = withNew;
  if (withNew.length > MAX_TABS) {
    // Las fijadas no se descartan solas (salvo que TODAS lo estén).
    const pool = withNew.filter((t) => t.id !== tab.id);
    const candidates = pool.some((t) => !t.pinned) ? pool.filter((t) => !t.pinned) : pool;
    const victim = candidates.reduce((oldest, t) => (t.updatedAt < oldest.updatedAt ? t : oldest));
    lastCapacityDrop = victim;
    // También se puede deshacer (restoreLastClosed), como un cierre a mano.
    lastClosed = { tab: victim, index: withNew.indexOf(victim), wasActive: false };
    tabs = withNew.filter((t) => t.id !== victim.id);
  }
  setState({ tabs, activeId: tab.id });
  return tab;
}

/** Devuelve (una sola vez) la pestaña que el último openTab descartó por tope. */
export function takeLastCapacityDrop(): ReadingTab | null {
  const t = lastCapacityDrop;
  lastCapacityDrop = null;
  return t;
}

/** Marca `id` como activa. Devuelve la pestaña para que quien llama navegue. */
export function activateTab(id: string): ReadingTab | null {
  hydrate();
  const tab = state.tabs.find((t) => t.id === id);
  if (!tab) return null;
  if (state.activeId !== id) setState({ ...state, activeId: id });
  return tab;
}

/**
 * Cierra una pestaña. Si era la activa, `next` es la pestaña vecina a la que
 * el lector debe navegar (o null si no queda ninguna).
 */
export function closeTab(id: string): { wasActive: boolean; next: ReadingTab | null } {
  hydrate();
  const idx = state.tabs.findIndex((t) => t.id === id);
  if (idx === -1) return { wasActive: false, next: null };
  const wasActive = state.activeId === id;
  lastClosed = { tab: state.tabs[idx], index: idx, wasActive };
  const tabs = state.tabs.filter((t) => t.id !== id);
  let activeId = state.activeId;
  let next: ReadingTab | null = null;
  if (wasActive) {
    next = tabs[idx] ?? tabs[idx - 1] ?? null;
    activeId = next?.id ?? null;
  }
  setState({ tabs, activeId });
  return { wasActive, next };
}

/**
 * Reabre la última pestaña cerrada en su posición original ("Deshacer").
 * Devuelve la pestaña (activa de nuevo si lo era, para que el lector navegue) o
 * null si ya no hay nada que deshacer / ya está abierta.
 */
export function restoreLastClosed(): { tab: ReadingTab; reactivate: boolean } | null {
  hydrate();
  const lc = lastClosed;
  if (!lc) return null;
  lastClosed = null;
  if (state.tabs.some((t) => t.id === lc.tab.id)) return null;
  const tabs = [...state.tabs];
  tabs.splice(Math.min(lc.index, tabs.length), 0, lc.tab);
  const activeId = lc.wasActive ? lc.tab.id : state.activeId;
  setState({ tabs, activeId });
  return { tab: lc.tab, reactivate: lc.wasActive };
}

/** Pone (o quita, con texto vacío) el nombre propio de una pestaña. */
export function renameTab(id: string, title: string): void {
  hydrate();
  const clean = title.trim().replace(/\s+/g, " ").slice(0, MAX_TITLE) || null;
  const tab = state.tabs.find((t) => t.id === id);
  if (!tab || (tab.title ?? null) === clean) return;
  setState({ ...state, tabs: state.tabs.map((t) => (t.id === id ? { ...t, title: clean } : t)) });
}

/**
 * Copia una pestaña (mismo sitio, posición y miniatura) justo detrás de ella,
 * sin activarla. null si ya se está en el tope: duplicar no debe cerrar otra.
 */
export function duplicateTab(id: string): ReadingTab | null {
  hydrate();
  const idx = state.tabs.findIndex((t) => t.id === id);
  if (idx === -1 || state.tabs.length >= MAX_TABS) return null;
  const src = state.tabs[idx];
  // Un poco "más vieja" que el original: en el conmutador (recientes primero)
  // queda justo a su lado.
  const copy: ReadingTab = {
    ...src,
    id: makeId(),
    jump: false,
    jumpFrom: null,
    updatedAt: src.updatedAt - 1,
  };
  const tabs = [...state.tabs];
  tabs.splice(idx + 1, 0, copy);
  setState({ ...state, tabs });
  return copy;
}

/**
 * Cierra varias a la vez (selección del conmutador). Nunca deja cero: si se
 * eligieron todas, se conserva la activa. Devuelve la nueva activa si la
 * anterior se cerró (para que el lector navegue).
 */
export function closeTabs(ids: string[]): { next: ReadingTab | null } {
  hydrate();
  const drop = new Set(ids);
  if (state.tabs.every((t) => drop.has(t.id)) && state.activeId) drop.delete(state.activeId);
  const tabs = state.tabs.filter((t) => !drop.has(t.id));
  if (tabs.length === state.tabs.length) return { next: null };
  lastClosed = null; // "Deshacer" es de un solo cierre; un lote no se deshace a medias
  let activeId = state.activeId;
  let next: ReadingTab | null = null;
  if (activeId && drop.has(activeId)) {
    const idx = state.tabs.findIndex((t) => t.id === activeId);
    next =
      state.tabs.slice(idx + 1).find((t) => !drop.has(t.id)) ??
      [...state.tabs.slice(0, idx)].reverse().find((t) => !drop.has(t.id)) ??
      null;
    activeId = next?.id ?? null;
  }
  setState({ tabs, activeId });
  return { next };
}

/** Nuevo orden manual (arrastrar en el conmutador). Ids desconocidos se ignoran,
 *  las que falten van al final y las fijadas, siempre primero. */
export function reorderTabs(ids: string[]): void {
  hydrate();
  const byId = new Map(state.tabs.map((t) => [t.id, t]));
  const seen = new Set<string>();
  const tabs: ReadingTab[] = [];
  for (const id of ids) {
    const t = byId.get(id);
    if (t && !seen.has(id)) {
      tabs.push(t);
      seen.add(id);
    }
  }
  for (const t of state.tabs) if (!seen.has(t.id)) tabs.push(t);
  // Las fijadas siguen siempre primero.
  const sorted = [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];
  if (sorted.every((t, i) => t === state.tabs[i])) return;
  setState({ ...state, tabs: sorted });
}

/** Fija (o suelta, si ya lo estaban todas) estas pestañas. Las fijadas van
 *  primero, en el orden en que estaban. */
export function togglePinned(ids: string[]): boolean {
  hydrate();
  const set = new Set(ids);
  const targets = state.tabs.filter((t) => set.has(t.id));
  if (targets.length === 0) return false;
  const pin = !targets.every((t) => t.pinned);
  const mapped = state.tabs.map((t) => (set.has(t.id) ? { ...t, pinned: pin } : t));
  const tabs = [...mapped.filter((t) => t.pinned), ...mapped.filter((t) => !t.pinned)];
  setState({ ...state, tabs });
  return pin;
}

/** Cierra todas menos la activa (se conserva donde se está leyendo) y las
 *  fijadas. */
export function closeOthers(): void {
  hydrate();
  const keep = state.tabs.filter((t) => t.id === state.activeId || t.pinned);
  setState({
    tabs: keep,
    activeId: state.tabs.some((t) => t.id === state.activeId)
      ? state.activeId
      : (keep[0]?.id ?? null),
  });
}

// ── Entrada desde FUERA de la app ───────────────────────────────────────────
// Una notificación (o un enlace compartido) CARGA la página directamente en
// /biblia/libro/capítulo?verse=… (el SW navega la ventana o abre otra). El
// lector, al llegar, movía la pestaña activa hasta ahí como si se siguiera
// leyendo, y la lectura anterior se perdía. Eso es un SALTO (prepareJump): se
// detecta una sola vez por carga, comparando con la URL con que se cargó.
let externalEntryChecked = false;

/** true (solo la primera vez) si la página se cargó en este capítulo con un
 *  versículo o un pasaje marcado (`verse`/`hl`), es decir, desde fuera. */
export function consumeExternalEntry(loc: { book: string; chapter: number }): boolean {
  if (externalEntryChecked || typeof window === "undefined") return false;
  externalEntryChecked = true;
  try {
    const nav = performance.getEntriesByType?.("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    // Recargar o volver con «Atrás» del navegador no es entrar desde fuera.
    if (!nav || nav.type === "reload" || nav.type === "back_forward") return false;
    const url = new URL(nav.name);
    if (url.pathname !== `/biblia/${loc.book}/${loc.chapter}`) return false;
    return url.searchParams.has("verse") || url.searchParams.has("hl");
  } catch {
    return false;
  }
}

// ── Señal de "pestaña nueva" del botón + del conmutador ─────────────────────
export function markPendingNewTab(): void {
  pendingNewTab = true;
}
export function consumePendingNewTab(): boolean {
  if (!pendingNewTab) return false;
  pendingNewTab = false;
  return true;
}
/** Mira la bandera SIN consumirla (para que la lista de Biblia no auto-reanude
 *  cuando el "+" del conmutador dejó una pestaña nueva pendiente). */
export function hasPendingNewTab(): boolean {
  return pendingNewTab;
}

// ── Saltos: abrir un pasaje SIN perder la lectura actual ────────────────────

/** Cambio de pestaña en curso: las pestañas ya están colocadas (salto,
 *  "Volver", conmutador) y la navegación aún no ha llegado al lector. */
let pendingNav: { book: string; chapter: number; at: number } | null = null;

/** Avisa de que el lector va a navegar a `loc` por un cambio de pestaña. */
export function markNavigating(loc: { book: string; chapter: number }): void {
  pendingNav = { book: loc.book, chapter: loc.chapter, at: Date.now() };
}

/**
 * El lector pregunta antes de sincronizar la pestaña activa: mientras la
 * navegación de un cambio de pestaña no ha llegado a su destino, NO debe
 * sincronizar — el cambio de versión llega un render antes que la ruta y
 * movería la pestaña recién activada al capítulo que se deja. Al llegar, se
 * limpia.
 */
export function isNavigationInFlight(loc: { book: string; chapter: number }): boolean {
  if (!pendingNav) return false;
  if (
    (pendingNav.book === loc.book && pendingNav.chapter === loc.chapter) ||
    Date.now() - pendingNav.at > 3000
  ) {
    pendingNav = null;
    return false;
  }
  return true;
}

export type JumpResult = {
  /** same: ya se estaba ahí · existing: otra pestaña ya lo tenía abierto ·
   *  reused: se reutilizó la pestaña de consulta · new: pestaña nueva. */
  kind: "same" | "existing" | "reused" | "new";
  /** Pestaña que queda activa (destino). */
  tab: ReadingTab | null;
  /** Pestaña con la lectura que se deja atrás (para "Volver"), si la hay. */
  back: ReadingTab | null;
};

/**
 * Prepara las pestañas para un SALTO a `loc` (llamar ANTES de navegar):
 * - Si la pestaña activa ya está ahí → nada.
 * - Si otra pestaña ya tiene ese pasaje → se activa esa (no se duplica).
 * - Si la activa es de consulta (otro salto sin seguir leyendo) → se reutiliza.
 * - Si no → pestaña nueva de consulta; la lectura actual queda en la suya.
 * El lector, al llegar, sincroniza la activa con la ubicación (ya coincide).
 */
export function prepareJump(loc: ReadingLocation): JumpResult {
  hydrate();
  markNavigating(loc);
  const active = state.tabs.find((t) => t.id === state.activeId) ?? null;
  const samePlace = (t: ReadingTab) =>
    t.version === loc.version && t.book === loc.book && t.chapter === loc.chapter;
  // Sin pestañas aún (el lector creará la primera al llegar) o ya se está ahí:
  // no hay nada que proteger y el lector sincroniza como siempre.
  if (!active || samePlace(active)) {
    pendingNav = null;
    return { kind: "same", tab: active, back: null };
  }

  const existing = state.tabs.find((t) => t.id !== active.id && samePlace(t));
  if (existing) {
    const back = active.jump ? (state.tabs.find((t) => t.id === active.jumpFrom) ?? null) : active;
    setState({ ...state, activeId: existing.id });
    return { kind: "existing", tab: existing, back: back?.id === existing.id ? null : back };
  }

  if (active.jump) {
    const reused: ReadingTab = {
      ...active,
      version: loc.version,
      book: loc.book,
      chapter: loc.chapter,
      verse: loc.verse ?? null,
      ref: null,
      scrollRatio: 0,
      anchorV: null,
      anchorOffset: 0,
      preview: null,
      updatedAt: Date.now(),
    };
    setState({ ...state, tabs: state.tabs.map((t) => (t.id === active.id ? reused : t)) });
    const back = state.tabs.find((t) => t.id === active.jumpFrom) ?? null;
    return { kind: "reused", tab: reused, back };
  }

  const created = openTab(loc);
  const tabs = state.tabs.map((t) =>
    t.id === created.id ? { ...t, jump: true, jumpFrom: active.id } : t,
  );
  setState({ ...state, tabs });
  // Si el tope descartó justo la pestaña de origen, no hay a dónde volver.
  const back = state.tabs.find((t) => t.id === active.id) ?? null;
  return { kind: "new", tab: tabs.find((t) => t.id === created.id) ?? created, back };
}

// ── Conmutador abierto/cerrado ──────────────────────────────────────────────
// Fuera del estado de React del lector a propósito: como useState del lector,
// abrir o cerrar el conmutador re-renderizaba el lector ENTERO (miles de
// nodos) justo en el primer cuadro de la animación. Solo el conmutador se
// suscribe; el lector consulta isSwitcherOpen() cuando lo necesita.
let switcherOpen = false;
const switcherListeners = new Set<() => void>();
export function isSwitcherOpen(): boolean {
  return switcherOpen;
}
export function setSwitcherOpen(open: boolean): void {
  if (switcherOpen === open) return;
  switcherOpen = open;
  switcherListeners.forEach((l) => l());
}
export function subscribeSwitcher(cb: () => void): () => void {
  switcherListeners.add(cb);
  return () => switcherListeners.delete(cb);
}

// ── ¿Qué muestra ya el lector? ──────────────────────────────────────────────
// El conmutador, al elegir una pestaña, amplía su tarjeta hasta la pantalla y
// espera a que el lector la tenga YA colocada debajo antes de retirarse (si no,
// asomaría el capítulo anterior o la posición sin restaurar).
let readerAt: string | null = null;
const readerAtWaiters = new Set<() => void>();
const locKey = (l: { version: string; book: string; chapter: number }) =>
  `${l.version}|${l.book}|${l.chapter}`;

/** El lector llama a esto cuando ha pintado y colocado `loc`. */
export function notifyReaderAt(loc: { version: string; book: string; chapter: number }): void {
  readerAt = locKey(loc);
  readerAtWaiters.forEach((w) => w());
}

/** Se resuelve cuando el lector muestra `loc` (o al pasar `timeoutMs`). */
export function waitReaderAt(
  loc: { version: string; book: string; chapter: number },
  timeoutMs: number,
): Promise<void> {
  const key = locKey(loc);
  if (readerAt === key) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      readerAtWaiters.delete(check);
      clearTimeout(t);
      resolve();
    };
    const check = () => {
      if (readerAt === key) done();
    };
    const t = setTimeout(done, timeoutMs);
    readerAtWaiters.add(check);
  });
}
