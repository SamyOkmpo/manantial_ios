import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Check, Columns2, MoreHorizontal, Pin, Plus, Trash2, X } from "lucide-react";
import { BOOKS_BY_SLUG, getVersion, type BibleVersionId } from "@/lib/bible";
import { useIsoLayoutEffect } from "@/hooks/useIsoLayoutEffect";
import { useReadingTabs, useSwitcherOpen } from "@/hooks/useReadingTabs";
import { haptic } from "@/lib/haptics";
import { showNav } from "@/hooks/useAutoHideNav";
import * as readingTabs from "@/lib/reading-tabs";
import { MAX_TABS, type ReadingTab, type TabPreview } from "@/lib/reading-tabs";
import { TabActionsSheet } from "@/components/TabActionsSheet";
import { MAX_PARALLEL_COLUMNS } from "@/lib/parallel-reading";

// ── Movimiento ──────────────────────────────────────────────────────────────
// Cuadrícula de miniaturas (estilo Safari). Cada miniatura ES la pantalla en
// pequeño: mismo ancho de viewport y el texto en su sitio (TabPreview.vw/x/y0),
// así una sola escala uniforme de la CUADRÍCULA entera lleva una miniatura a la
// pantalla exacta:
//  · Abrir: la cuadrícula arranca ampliada (la miniatura actual = la página que
//    lees) y se aleja hasta su tamaño.
//  · Elegir: se amplía hasta que la miniatura elegida llena la pantalla; el
//    lector navega por DEBAJO y, cuando ya muestra esa pestaña en su sitio, el
//    conmutador se retira (debajo está lo mismo, sin salto).
// La miniatura en reposo es más baja que la pantalla; durante la ampliación una
// "cola" con el resto de la página aparece/desaparece con un fundido, y caja +
// cola = la pantalla al píxel. Solo transform/opacity con la Web Animations
// API: corre en el compositor aunque el hilo principal esté pintando.
// La transformación es "de la cuadrícula", pero se aplica a cada tarjeta
// VISIBLE por separado (mismo resultado en pantalla) y las de fuera se ocultan
// mientras dura (ver zoomTiles): escalar la cuadrícula entera obligaba a pintar
// TODAS las miniaturas, también las de fuera de pantalla, a la escala de la
// pantalla completa (~×2,3) y, con muchas pestañas, la animación iba a tirones.
const OPEN_MS = 520;
const CLOSE_MS = 460;
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
// Fundido final sobre el lector ya colocado (tapa diferencias de un píxel).
const REVEAL_MS = 140;
// …y más largo si la miniatura NO es la pantalla al píxel (pestaña de otro
// dispositivo o sin captura, otro tema, el móvil girado): así el cambio de la
// miniatura al lector real se funde en vez de verse como un salto.
const REVEAL_SOFT_MS = 300;

/** ¿La miniatura de `tab` es la pantalla tal cual se verá ahora? */
function exactPreview(tab: ReadingTab | null, pageBg: string): boolean {
  const p = tab?.preview;
  if (!p?.html || !p.vw || !p.vh) return false;
  if (p.vw !== window.innerWidth || Math.abs(p.vh - window.innerHeight) > 2) return false;
  return miniColors(p, pageBg).bg === p.bg;
}
// Si el capítulo tarda (versión de API sin caché, mala señal), no esperar más
// que esto. Mientras, se ve la miniatura a pantalla completa (la página tal
// como quedó). Con 1,5 s el conmutador se retiraba sobre la página aún vacía y,
// al llegar el texto, la lectura saltaba de golpe a su sitio. El lector avisa
// también si el capítulo falla, así que esto solo cuenta si nada responde.
const SETTLE_TIMEOUT_MS = 6000;
// Cerrar una miniatura (X): encoge y se funde; luego las demás tapan el hueco.
const EXIT_MS = 200;
// Mantener pulsada una miniatura la levanta: arrastrar = reordenar; soltar sin
// moverla = sus opciones (nombre, duplicar, enlace…).
const LIFT_MS = 380;
// Radio de las miniaturas (px); la cola solapa la caja en este alto.
const R = 22;
// Alto del pie (nombre + detalle) bajo cada miniatura.
const CAP_H = 44;
// Margen (px) al decidir qué tarjetas se ven durante una ampliación (cubre el
// rebote del muelle).
const ZOOM_MARGIN = 80;

// Curvas de muelle como `linear()` (física de resorte, corre en el compositor).
// `k` acelera el muelle para que llegue a 1 dentro de la duración (sin el salto
// final de forzar el último punto).
function spring(damping: number, ms: number, k: number): string {
  const w = ((2 * Math.PI) / (ms / 1000)) * k;
  const pts: number[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = (i / 48) * (ms / 1000);
    let x: number;
    if (damping < 1) {
      const wd = w * Math.sqrt(1 - damping * damping);
      x =
        1 -
        Math.exp(-damping * w * t) * (Math.cos(wd * t) + ((damping * w) / wd) * Math.sin(wd * t));
    } else x = 1 - Math.exp(-w * t) * (1 + w * t);
    pts.push(+x.toFixed(4));
  }
  pts[48] = 1;
  return `linear(${pts.join(", ")})`;
}
let easings: { open: string; close: string; soft: string } | null = null;
function ease() {
  if (!easings) {
    const ok =
      typeof CSS !== "undefined" && CSS.supports("animation-timing-function", "linear(0, 1)");
    easings = ok
      ? {
          open: spring(0.82, OPEN_MS, 0.95),
          close: spring(1, CLOSE_MS, 1.25),
          soft: spring(0.78, 420, 1),
        }
      : { open: EASE, close: EASE, soft: EASE };
  }
  return easings;
}

// Color estable por pestaña (punto bajo la miniatura y tinte del fondo).
function tabColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return `var(--tab-c${Math.abs(h) % 8})`;
}

// "Hace 20 min", "Ayer"… para el pie de cada pestaña.
function ago(ts: number): string {
  const min = Math.round((Date.now() - ts) / 60000);
  if (min < 1) return "Ahora";
  if (min < 60) return `Hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `Hace ${h} h`;
  const d = Math.round(h / 24);
  if (d <= 1) return "Ayer";
  if (d < 7) return `Hace ${d} días`;
  return new Date(ts).toLocaleDateString("es", { day: "numeric", month: "short" });
}

// ¿Es oscuro este color css? Para saber si una miniatura se capturó en otro
// tema que el actual. Vale cualquier formato: Safari devuelve los colores de
// la app como `oklch(...)` (no `rgb(...)`), así que se pinta en un lienzo de
// 1 px y se lee el píxel. Con caché: hay pocos colores distintos.
const darkCache = new Map<string, boolean | null>();
let probe: CanvasRenderingContext2D | null | undefined;
function isDark(color: string | undefined): boolean | null {
  if (!color || typeof document === "undefined") return null;
  const hit = darkCache.get(color);
  if (hit !== undefined) return hit;
  let out: boolean | null = null;
  try {
    if (probe === undefined) {
      const c = document.createElement("canvas");
      c.width = c.height = 1;
      probe = c.getContext("2d", { willReadFrequently: true });
    }
    if (probe) {
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = "#808080";
      probe.fillStyle = color; // si no se entiende, se queda el gris: se descarta abajo
      probe.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
      out = a < 128 ? null : 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
    }
  } catch {
    out = null;
  }
  darkCache.set(color, out);
  return out;
}

/** Fondo y texto con que se pinta una miniatura: los suyos si se capturó en el
 *  mismo tema que el actual (cuadra al píxel al ampliar); si no, los de ahora,
 *  para que no salga una tarjeta negra junto a una blanca. */
function miniColors(preview: TabPreview, pageBg: string): { bg: string; fg: string } {
  const a = isDark(preview.bg);
  const b = isDark(pageBg);
  const same = a !== null && a === b;
  return same ? { bg: preview.bg, fg: preview.fg } : { bg: pageBg, fg: "var(--foreground)" };
}

/** Interlineado de la miniatura como PROPORCIÓN (p. ej. 1.8), como lo define el
 *  lector: así cada elemento lo calcula con su propio tamaño de letra. Se
 *  guardaba en px (el del texto, 34 px) y lo heredaban también los títulos de
 *  sección (16 px de letra → 28,8 px en el lector, 34 en la miniatura): 5 px de
 *  más por título y, al ampliar, la miniatura no cuadraba con el lector. Vale
 *  para las miniaturas ya guardadas. */
function miniLineHeight(p: TabPreview): string {
  const lh = parseFloat(p.lineHeight);
  if (p.lineHeight.trim().endsWith("px") && lh > 0 && p.fontSize > 0) {
    return String(+(lh / p.fontSize).toFixed(4));
  }
  return p.lineHeight;
}

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ── Cromo del lector (cabecera, riel, barra inferior) ───────────────────────
// Al abrir, la tarjeta cubre la pantalla y taparía de golpe la cabecera y las
// barras: se suben un instante POR ENCIMA del conmutador y se funden (styles.css,
// `ts-chrome-*` sobre [data-reader-chrome]). Al volver, reaparecen igual.
function chromeHide() {
  const root = document.documentElement;
  root.classList.add("ts-chrome-anim", "ts-chrome-top");
  requestAnimationFrame(() => root.classList.add("ts-chrome-hide"));
  setTimeout(() => root.classList.remove("ts-chrome-top"), 260);
}
function chromeShow() {
  const root = document.documentElement;
  root.classList.add("ts-chrome-anim", "ts-chrome-top");
  root.classList.remove("ts-chrome-hide");
  setTimeout(() => root.classList.remove("ts-chrome-top", "ts-chrome-anim"), 260);
}
/** Al ELEGIR una pestaña: los controles se colocan ya en su sitio (invisibles:
 *  bajo `ts-chrome-hide` no animan la posición) y se funden por ENCIMA de la
 *  tarjeta mientras se amplía. Cuando llena la pantalla ya están ahí, como en
 *  Safari o Logos; al retirarse el conmutador no cambia nada. Antes aparecían
 *  al final, cuando el conmutador ya se iba, y se notaba el salto. Siguen por
 *  encima hasta que el conmutador se desmonta (chromeReset). */
function chromeReveal(delay: number) {
  const root = document.documentElement;
  showNav();
  root.classList.add("ts-chrome-anim", "ts-chrome-top");
  setTimeout(() => root.classList.remove("ts-chrome-hide"), delay);
}
function chromeReset() {
  document.documentElement.classList.remove("ts-chrome-anim", "ts-chrome-top", "ts-chrome-hide");
}

// Miniatura EXACTA: la pantalla tal cual se veía (mismo ancho de viewport, el
// texto en su x/y), escalada al ancho de la tarjeta con la variable --cw.
function ScreenMiniature({ preview, pageBg }: { preview: TabPreview; pageBg: string }) {
  const vw = preview.vw!;
  const { bg, fg } = miniColors(preview, pageBg);
  // y0 es donde EMPIEZA el primer bloque capturado (su borde). Aquí ese bloque
  // vuelve a llevar su margen de arriba —y el de lo que tenga dentro, que se
  // suma—, y quedaba más abajo que en el lector: arriba del capítulo, 17 px
  // (el número y el título llevan margen). Al ampliar no cuadraba y se veía el
  // texto doble un instante. Se mide dónde quedó y se compensa, antes de pintar.
  const htmlRef = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  useIsoLayoutEffect(() => {
    const first = htmlRef.current?.firstElementChild as HTMLElement | null;
    setShift(first ? first.offsetTop : 0);
  }, [preview.html]);
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: bg }}>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: `${vw}px`,
          height: `${preview.vh}px`,
          transformOrigin: "0 0",
          transform: `scale(calc(var(--cw) / ${vw}))`,
          pointerEvents: "none",
        }}
      >
        <div
          ref={htmlRef}
          style={{
            position: "absolute",
            left: `${preview.x ?? 0}px`,
            top: `${(preview.y0 ?? 0) - shift}px`,
            width: `${preview.cw ?? preview.width}px`,
            fontFamily: preview.fontFamily,
            fontSize: `${preview.fontSize}px`,
            lineHeight: miniLineHeight(preview),
            color: fg,
          }}
          dangerouslySetInnerHTML={{ __html: preview.html ?? "" }}
        />
      </div>
    </div>
  );
}

// Miniaturas guardadas antes de este formato (sin vw): el HTML recortado (con
// offsetY) o el capítulo entero (por scrollRatio). Se regeneran al volver a la
// pestaña; mientras, se ven bien aunque la ampliación no cuadre al píxel.
function LegacyMiniature({
  preview,
  scrollRatio,
  pageBg,
}: {
  preview: TabPreview;
  scrollRatio: number;
  pageBg: string;
}) {
  const { bg, fg } = miniColors(preview, pageBg);
  const clipRef = useRef<HTMLDivElement>(null);
  const miniRef = useRef<HTMLDivElement>(null);
  const [{ k, ty }, setTransform] = useState({ k: 0.7, ty: 0 });
  useIsoLayoutEffect(() => {
    const clip = clipRef.current;
    const mini = miniRef.current;
    if (!clip || !mini) return;
    const scale = preview.width > 0 ? clip.clientWidth / preview.width : 1;
    if (preview.offsetY != null) {
      setTransform({ k: scale, ty: preview.offsetY * scale });
      return;
    }
    const prevZoom = mini.style.zoom;
    mini.style.zoom = "1";
    const naturalH = mini.scrollHeight;
    mini.style.zoom = prevZoom;
    const max = Math.max(naturalH * scale - clip.clientHeight, 0);
    setTransform({ k: scale, ty: Math.min(Math.max(scrollRatio, 0) * max, max) });
  }, [preview.html, preview.width, preview.offsetY, scrollRatio]);
  return (
    <div ref={clipRef} className="absolute inset-0 overflow-hidden" style={{ background: bg }}>
      <div style={{ transform: `translateY(${-Math.round(ty)}px)`, pointerEvents: "none" }}>
        <div
          ref={miniRef}
          style={{
            width: `${preview.width}px`,
            zoom: k,
            fontFamily: preview.fontFamily,
            fontSize: `${preview.fontSize}px`,
            lineHeight: miniLineHeight(preview),
            color: fg,
            padding:
              preview.offsetY != null ? `56px ${preview.padX}px 0` : `56px ${preview.padX}px`,
          }}
          dangerouslySetInnerHTML={{ __html: preview.html ?? "" }}
        />
      </div>
    </div>
  );
}

// Sin miniatura HTML (capítulo enorme o pestaña aún sin capturar): texto plano.
function PlainMiniature({ tab, fontStack }: { tab: ReadingTab; fontStack: string }) {
  const preview = tab.preview;
  const bookName = BOOKS_BY_SLUG[tab.book]?.name ?? tab.book;
  return (
    <div className="absolute inset-0 overflow-hidden bg-background">
      <div
        className="px-4 pt-14 text-foreground"
        style={{ fontFamily: fontStack, fontSize: "11px", lineHeight: 1.75 }}
      >
        {preview?.heading && (
          <div className="text-center font-semibold text-caption mb-1.5">{preview.heading}</div>
        )}
        {preview && preview.lines.length > 0 ? (
          preview.lines.map((l) => (
            <span key={l.v}>
              <sup className="text-[7px] text-muted-foreground font-sans mr-[2px]">{l.v}</sup>
              {l.t}{" "}
            </span>
          ))
        ) : (
          <div className="text-muted-foreground text-label">
            {bookName} {tab.chapter}
          </div>
        )}
      </div>
    </div>
  );
}

function Miniature({
  tab,
  pageBg,
  fontStack,
  eager,
}: {
  tab: ReadingTab;
  pageBg: string;
  fontStack: string;
  /** Visible al abrir: se pinta ya. Las demás, al acercarse (ver abajo). */
  eager: boolean;
}) {
  // Al abrir solo se montan las miniaturas que caben en pantalla (alrededor de
  // la actual): montar las 12 de golpe —cada una es una pantalla de texto—
  // alargaba la apertura con cada pestaña. Las demás se pintan cuando se
  // acercan al desplazar (margen de una pantalla: antes de verse).
  const holder = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(eager);
  useEffect(() => {
    if (show) return;
    const el = holder.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setShow(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShow(true);
          io.disconnect();
        }
      },
      { rootMargin: "100% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [show]);
  const preview = tab.preview;
  // Capturada en el OTRO modo (claro/oscuro): sus subrayados van mezclados con
  // el fondo de entonces y se verían claros en oscuro (o al revés). Se muestra
  // el texto plano hasta que se vuelva a esa pestaña y se recapture.
  const otherMode =
    !!preview?.html &&
    (() => {
      const a = isDark(preview.bg);
      const b = isDark(pageBg);
      return a !== null && b !== null && a !== b;
    })();
  if (!show) {
    const bg = preview ? miniColors(preview, pageBg).bg : pageBg;
    return <div ref={holder} className="absolute inset-0" style={{ background: bg }} />;
  }
  if (otherMode) return <PlainMiniature tab={tab} fontStack={fontStack} />;
  if (preview?.html && preview.vw) return <ScreenMiniature preview={preview} pageBg={pageBg} />;
  if (preview?.html)
    return <LegacyMiniature preview={preview} scrollRatio={tab.scrollRatio} pageBg={pageBg} />;
  return <PlainMiniature tab={tab} fontStack={fontStack} />;
}

type Geo = { cols: number; tw: number; hb: number; full: number };

function computeGeo(): Geo {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const cols = vw >= 700 ? 3 : 2;
  const pad = 18;
  const gap = 18;
  const tw = Math.floor(Math.min((vw - 2 * pad - (cols - 1) * gap) / cols, 280));
  const full = (vh * tw) / vw;
  // Como Safari: la miniatura en reposo es más baja que la pantalla.
  const hb = Math.round(Math.min(full, tw * 1.42));
  return { cols, tw, hb, full };
}

// Memo: cada cambio de fase del conmutador (fin de la apertura, inicio de la
// salida, entrar en «Seleccionar») re-renderizaba TODAS las miniaturas justo en
// el cuadro en que arranca o termina la animación (un tirón visible). Así solo
// se repinta la tarjeta cuyas props cambian.
const TabTile = memo(function TabTile({
  tab,
  geo,
  active,
  selected,
  selecting,
  closable,
  withTail,
  pageBg,
  fontStack,
  eager,
  onClose,
}: {
  tab: ReadingTab;
  geo: Geo;
  /** Cabe en la pantalla al abrir (su miniatura se pinta ya). */
  eager: boolean;
  active: boolean;
  selected: boolean;
  selecting: boolean;
  closable: boolean;
  /** Cola con el resto de la página (solo la miniatura que se amplía). */
  withTail: boolean;
  pageBg: string;
  fontStack: string;
  /** Estable (no cambia entre renders): recibe el id de la pestaña. */
  onClose: (id: string) => void;
}) {
  const version = getVersion(tab.version as BibleVersionId);
  const versionShort = version?.short ?? tab.version.toUpperCase();
  const place = tab.ref ?? `${BOOKS_BY_SLUG[tab.book]?.name ?? tab.book} ${tab.chapter}`;
  const name = tab.title ?? place;
  const { hb, full } = geo;
  return (
    <div
      data-tile
      data-id={tab.id}
      data-active={active ? "" : undefined}
      data-selected={selected ? "" : undefined}
      // La que se amplía: por encima de las vecinas y la única que esconde su
      // pie y su X durante la animación (styles.css).
      data-hero={withTail ? "" : undefined}
      className="tab-tile relative min-w-0 flex flex-col"
      style={{ ["--tc" as string]: tabColor(tab.id) }}
    >
      <div
        data-thumb
        role="button"
        tabIndex={0}
        aria-label={
          (selecting ? (selected ? "Seleccionada: " : "Seleccionar: ") : "Abrir ") +
          (tab.title ? `${tab.title}, ${place}` : place) +
          `, ${version?.label ?? versionShort}` +
          (tab.pinned ? ", fijada" : "") +
          (active ? ", actual" : "")
        }
        aria-pressed={selecting ? selected : undefined}
        aria-current={active ? "true" : undefined}
        className="tab-thumb relative overflow-hidden bg-background cursor-pointer focus:outline-none focus-visible:outline-primary [contain:layout_paint]"
        style={{ height: hb }}
      >
        <Miniature tab={tab} pageBg={pageBg} fontStack={fontStack} eager={eager} />
        <div
          aria-hidden="true"
          className="tab-fade pointer-events-none absolute inset-0"
          // El desvanecido, del color de la miniatura (no del de la página).
          style={{
            ["--fade-bg" as string]: tab.preview ? miniColors(tab.preview, pageBg).bg : pageBg,
          }}
        />
        {/* Fijada: insignia con el alfiler arriba a la izquierda (la X va a la
            derecha), visible de un vistazo en toda la cuadrícula. */}
        {tab.pinned && (
          <span
            aria-hidden="true"
            className="tab-x tab-pin absolute top-[9px] left-[9px] z-[2] grid place-items-center size-[30px] rounded-full"
          >
            <Pin className="size-[14px]" strokeWidth={2.4} fill="currentColor" />
          </span>
        )}
        {selecting ? (
          <span
            aria-hidden="true"
            className="tab-check absolute top-[9px] right-[9px] z-[3] grid place-items-center size-[30px] rounded-full text-white"
          >
            <Check className="size-[15px]" strokeWidth={3} />
          </span>
        ) : (
          closable && (
            <button
              data-x
              onClick={(e) => {
                e.stopPropagation();
                onClose(tab.id);
              }}
              aria-label={`Cerrar ${name}`}
              className="tab-x tab-x-solid absolute top-[9px] right-[9px] z-[2] grid place-items-center size-[30px] rounded-full text-foreground"
            >
              <X className="size-[13px]" strokeWidth={2.6} />
            </button>
          )
        )}
      </div>
      {withTail && (
        <div
          data-tail
          aria-hidden="true"
          className="absolute left-0 w-full overflow-hidden bg-background pointer-events-none z-[3]"
          style={{
            top: hb - R,
            height: full - hb + R,
            borderRadius: `0 0 ${R}px ${R}px`,
            opacity: 0,
          }}
        >
          <div className="absolute inset-x-0" style={{ top: -(hb - R), height: full }}>
            <Miniature tab={tab} pageBg={pageBg} fontStack={fontStack} eager={eager} />
          </div>
        </div>
      )}
      <div
        className="tab-cap flex flex-col items-center gap-[3px] px-1 pt-2.5 text-center min-w-0"
        style={{ height: CAP_H }}
      >
        <span className="inline-flex max-w-full min-w-0 items-center justify-center gap-[7px]">
          <span aria-hidden="true" className="tab-dot size-[7px] shrink-0 rounded-full" />
          <b className="tab-name truncate font-display text-body font-semibold leading-tight text-foreground">
            {name}
          </b>
        </span>
        <small
          className={
            "inline-flex items-center gap-1 text-2xs font-bold uppercase tracking-label " +
            (active && !selecting ? "text-[color:var(--tc)]" : "text-muted-foreground")
          }
        >
          {active
            ? "Leyendo ahora"
            : tab.pinned
              ? `Fijada · ${versionShort}`
              : `${versionShort} · ${ago(tab.updatedAt)}`}
        </small>
      </div>
    </div>
  );
});

type SwitcherProps = {
  fontStack: string;
  onClose: () => void;
  onActivate: (tab: ReadingTab, opts?: { keepSwitcher?: boolean }) => void;
  onCloseTab: (id: string) => void;
  onCloseTabs: (ids: string[]) => void;
  onCloseOthers: () => void;
  onNewTab: () => void;
  /** Abrir varias pestañas (2–6) en Lectura paralela, una columna cada una. */
  onParallel: (tabs: ReadingTab[]) => void;
};

export function ReadingTabsSwitcher(props: SwitcherProps) {
  // Montado SOLO abierto, y suscrito aquí (no en el lector): cada cambio de las
  // pestañas re-renderizaba el lector entero.
  const open = useSwitcherOpen();
  if (!open) return null;
  return <SwitcherBody {...props} />;
}

function SwitcherBody({
  fontStack,
  onClose,
  onActivate,
  onCloseTab,
  onCloseTabs,
  onCloseOthers,
  onNewTab,
  onParallel,
}: SwitcherProps) {
  const { tabs, activeId } = useReadingTabs();
  // Fondo real del lector ahora (tema y fondo de página elegidos).
  const [pageBg] = useState(() => readingTabs.pageBackgroundColor());
  const [geo, setGeo] = useState<Geo>(() =>
    typeof window === "undefined" ? { cols: 2, tw: 168, hb: 238, full: 364 } : computeGeo(),
  );
  // enter → idle → leave. Fuera de "idle" no hay gestos ni toques.
  const [phase, setPhase] = useState<"enter" | "idle" | "leave">("enter");
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  // Miniatura que se amplía (lleva la cola): la actual al abrir, la elegida al salir.
  const [tailId, setTailId] = useState<string | null>(activeId);
  const [leaving, setLeaving] = useState<ReadingTab | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selRaw, setSel] = useState<string[]>([]);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  // Orden mientras se arrastra una miniatura (se guarda al soltar).
  const [dragOrder, setDragOrder] = useState<string[] | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const byId = new Map(tabs.map((t) => [t.id, t]));
  const order = (dragOrder ?? tabs.map((t) => t.id)).filter((id) => byId.has(id));
  // Pestañas que caben en pantalla al abrir: las filas alrededor de la actual,
  // que se centra (ver «Abrir»). Se calcula una vez; las demás se pintan al
  // acercarse.
  const [eagerIds] = useState(() => {
    const idx = Math.max(0, activeId ? order.indexOf(activeId) : 0);
    const row = Math.floor(idx / geo.cols);
    const vh = typeof window === "undefined" ? 800 : window.innerHeight;
    const reach = Math.ceil(vh / 2 / (geo.hb + CAP_H + 22));
    return new Set(order.filter((_, i) => Math.abs(Math.floor(i / geo.cols) - row) <= reach));
  });
  const idsKey = order.join(",");
  const activeTab = activeId ? (byId.get(activeId) ?? null) : null;
  // Solo las que siguen abiertas (la sincronización con la cuenta o "Cerrar"
  // pueden quitar una seleccionada; contaba en «N seleccionadas» y en Paralela).
  const sel = selRaw.filter((id) => byId.has(id));

  const tileOf = (id: string) =>
    gridRef.current?.querySelector<HTMLElement>(`[data-tile][data-id="${CSS.escape(id)}"]`) ?? null;

  // Transform de la CUADRÍCULA que deja `box` ocupando la pantalla exacta.
  const fullscreenOf = (box: HTMLElement) => {
    const g = gridRef.current!.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const s = window.innerWidth / b.width;
    const tx = -g.left - s * (b.left - g.left);
    const ty = -g.top - s * (b.top - g.top);
    return `translate(${tx}px, ${ty}px) scale(${s})`;
  };

  const anims = useRef<Animation[]>([]);
  const run = (el: Element | null, frames: Keyframe[], opts: KeyframeAnimationOptions) => {
    if (!el) return null;
    const a = el.animate(frames, opts);
    anims.current.push(a);
    return a;
  };
  const cancelAll = () => {
    anims.current.forEach((a) => a.cancel());
    anims.current = [];
  };
  const chromeEls = () => rootRef.current?.querySelectorAll(".tab-chrome") ?? [];
  // Termina la apertura (lo pone el efecto de abrir; ver skipOpen).
  const openDoneRef = useRef<(() => void) | null>(null);

  /** Oculta (data-off) las tarjetas fuera de la franja [top, bottom] (px de
   *  viewport) y devuelve las de dentro. */
  const cullTiles = (top: number, bottom: number) => {
    const shown: HTMLElement[] = [];
    gridRef.current?.querySelectorAll<HTMLElement>("[data-tile]").forEach((el) => {
      const r = el.getBoundingClientRect();
      const off = r.bottom < top || r.top > bottom;
      el.toggleAttribute("data-off", off);
      if (!off) shown.push(el);
    });
    return shown;
  };
  const uncullTiles = () =>
    gridRef.current?.querySelectorAll("[data-off]").forEach((el) => el.removeAttribute("data-off"));

  /** Ampliación entre la cuadrícula en reposo y `box` a pantalla completa.
   *  Durante el recorrido solo se ve lo que hay entre la pantalla y `box`, así
   *  que el resto se oculta y cada tarjeta visible lleva la transformación de la
   *  cuadrícula (origen = esquina de la cuadrícula, en coordenadas de la
   *  tarjeta). Devuelve cuándo termina. */
  const zoomTiles = (box: HTMLElement, toFull: boolean, opts: KeyframeAnimationOptions) => {
    const full = fullscreenOf(box);
    const sr = scrollRef.current!.getBoundingClientRect();
    const br = box.getBoundingClientRect();
    const shown = cullTiles(
      Math.min(sr.top, br.top) - ZOOM_MARGIN,
      Math.max(sr.bottom, br.bottom) + ZOOM_MARGIN,
    );
    const done = shown.map((el) => {
      const origin = `${-el.offsetLeft}px ${-el.offsetTop}px`;
      const a = run(
        el,
        [
          { transformOrigin: origin, transform: toFull ? "none" : full },
          { transformOrigin: origin, transform: toFull ? full : "none" },
        ],
        opts,
      );
      return a?.finished;
    });
    return Promise.all(done);
  };

  // ── Abrir ───────────────────────────────────────────────────────────────
  useIsoLayoutEffect(() => {
    const scroller = scrollRef.current;
    const grid = gridRef.current;
    if (!scroller || !grid) return;
    const hero = activeId ? tileOf(activeId) : null;
    // La pestaña actual, centrada (no arriba del todo: con muchas pestañas
    // había que bajar a buscarla).
    if (hero) {
      const sr = scroller.getBoundingClientRect();
      const hr = hero.getBoundingClientRect();
      const h = geo.hb + CAP_H;
      scroller.scrollTop = Math.max(
        0,
        scroller.scrollTop + (hr.top - sr.top) - (scroller.clientHeight - h) / 2 + 20,
      );
    }
    const box = hero?.querySelector<HTMLElement>("[data-thumb]") ?? null;
    const tail = hero?.querySelector<HTMLElement>("[data-tail]") ?? null;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (phaseRef.current === "enter") uncullTiles();
      setPhase((p) => (p === "enter" ? "idle" : p));
      setTailId((id) => (phaseRef.current === "leave" ? id : null));
    };
    openDoneRef.current = finish;
    if (reducedMotion() || !box) {
      run(rootRef.current, [{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: "ease-out" });
      const t = setTimeout(finish, 160);
      return () => clearTimeout(t);
    }
    chromeHide();
    const zoom = zoomTiles(box, false, { duration: OPEN_MS, easing: ease().open });
    run(tail, [{ opacity: 1 }, { opacity: 0 }], {
      duration: OPEN_MS * 0.42,
      easing: "ease-out",
      fill: "forwards",
    });
    chromeEls().forEach((el) =>
      run(el, [{ opacity: 0 }, { opacity: 1 }], {
        duration: 240,
        delay: OPEN_MS * 0.4,
        easing: "ease-out",
        fill: "backwards",
      }),
    );
    // Al terminar se muestran las de fuera (finish; estaban fuera de pantalla).
    zoom.then(finish, () => {});
    return cancelAll;
    // Solo al montar: es la animación de apertura.
  }, []);

  // Tocar (o la rueda) mientras se abre: la apertura salta a su final y el
  // gesto ya desplaza la cuadrícula. Antes la cuadrícula ignoraba los toques
  // (pointer-events: none) hasta acabar la animación: el gesto se iba al LECTOR
  // de debajo (lo desplazaba sin verse) y la cuadrícula se quedaba pegada hasta
  // levantar el dedo y volver a intentarlo.
  const skipOpen = () => {
    if (phaseRef.current !== "enter") return;
    anims.current.forEach((a) => {
      try {
        a.finish();
      } catch {
        /* animación ya cancelada */
      }
    });
    anims.current = [];
    openDoneRef.current?.();
  };

  // Al desmontar por otra vía (pestaña nueva, salir del lector) el cromo vuelve.
  useEffect(() => chromeReset, []);

  // Girar el teléfono / cambiar el alto visible: la cuadrícula sigue la pantalla.
  useEffect(() => {
    const onResize = () => setGeo(computeGeo());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // ── Elegir (o volver a la actual) ───────────────────────────────────────
  const leavingToNew = useRef(false);
  const leaveTo = (tab: ReadingTab | null) => {
    if (phaseRef.current === "leave") return;
    phaseRef.current = "leave";
    setPhase("leave");
    setMoreOpen(false);
    cancelAll();
    if (tab) setTailId(tab.id);
    setLeaving(tab ?? activeTab);
  };
  // La animación de salida corre tras pintar la cola de la elegida.
  useIsoLayoutEffect(() => {
    // La salida hacia una pestaña NUEVA tiene su propia animación (leaveToNew).
    if (phase !== "leave" || leavingToNew.current) return;
    const tab = leaving;
    const grid = gridRef.current;
    const tile = tab ? tileOf(tab.id) : null;
    const box = tile?.querySelector<HTMLElement>("[data-thumb]") ?? null;
    const tail = tile?.querySelector<HTMLElement>("[data-tail]") ?? null;
    const navigates = !!tab && tab.id !== activeId;
    const go = () => {
      if (navigates) onActivate(tab!, { keepSwitcher: true });
    };
    const end = () => {
      // Ya visibles (chromeReveal); si la salida fue sin animación, aquí.
      if (reducedMotion() || !grid || !box) chromeShow();
      else document.documentElement.classList.remove("ts-chrome-hide");
      const fade = run(rootRef.current, [{ opacity: 1 }, { opacity: 0 }], {
        duration: exactPreview(tab, pageBg) ? REVEAL_MS : REVEAL_SOFT_MS,
        easing: "ease-out",
        fill: "forwards",
      });
      if (fade) fade.finished.then(onClose, onClose);
      else onClose();
    };
    if (reducedMotion() || !grid || !box) {
      go();
      end();
      return;
    }
    chromeEls().forEach((el) =>
      run(el, [{ opacity: 1 }, { opacity: 0 }], {
        duration: 160,
        easing: "ease-in",
        fill: "forwards",
      }),
    );
    // Los controles del lector se funden en la segunda mitad de la ampliación.
    chromeReveal(CLOSE_MS * 0.4);
    const zoom = zoomTiles(box, true, {
      duration: CLOSE_MS,
      easing: ease().close,
      fill: "forwards",
    });
    run(tail, [{ opacity: 0 }, { opacity: 1 }], {
      duration: 200,
      easing: "ease-out",
      fill: "forwards",
    });
    // Navegar tras el primer cuadro: la animación ya corre en el compositor y
    // el render del capítulo nuevo no la frena.
    requestAnimationFrame(() => requestAnimationFrame(go));
    const ready = navigates ? readingTabs.waitReaderAt(tab!, SETTLE_TIMEOUT_MS) : Promise.resolve();
    Promise.all([zoom, ready]).then(
      // Un cuadro más: que el lector ya colocado llegue a pintarse debajo.
      () => requestAnimationFrame(end),
      end,
    );
    // Solo una vez por salida.
  }, [phase, leaving]);

  // Paralela: sin ampliación (sale otra pantalla), un fundido corto.
  const leaveToParallel = (picked: ReadingTab[]) => {
    if (phaseRef.current === "leave") return;
    phaseRef.current = "leave";
    setPhase("leave");
    cancelAll();
    chromeShow();
    const fade = run(rootRef.current, [{ opacity: 1 }, { opacity: 0 }], {
      duration: 180,
      easing: "ease-out",
      fill: "forwards",
    });
    const go = () => onParallel(picked);
    if (fade) fade.finished.then(go, go);
    else go();
  };

  // Pestaña nueva ("+"): antes el conmutador desaparecía de golpe y saltaba a
  // /biblia. Ahora la cuadrícula se aleja y una página en blanco CRECE desde el
  // botón (como Safari) hasta cubrir la pantalla; con ella cubierta se navega
  // (con View Transition: fundido cruzado hacia la lista de libros).
  const plusRef = useRef<HTMLButtonElement>(null);
  const [newFrom, setNewFrom] = useState<{ x: number; y: number; r: number } | null>(null);
  const leaveToNew = () => {
    if (phaseRef.current !== "idle") return;
    const btn = plusRef.current;
    if (reducedMotion() || !btn) {
      onNewTab();
      return;
    }
    leavingToNew.current = true;
    phaseRef.current = "leave";
    setPhase("leave");
    setMoreOpen(false);
    cancelAll();
    const b = btn.getBoundingClientRect();
    setNewFrom({ x: b.left + b.width / 2, y: b.top + b.height / 2, r: b.width / 2 });
  };
  const newPanelRef = useRef<HTMLDivElement>(null);
  useIsoLayoutEffect(() => {
    if (!newFrom) return;
    const panel = newPanelRef.current;
    const reach = Math.hypot(
      Math.max(newFrom.x, window.innerWidth - newFrom.x),
      Math.max(newFrom.y, window.innerHeight - newFrom.y),
    );
    const at = `at ${newFrom.x}px ${newFrom.y}px`;
    chromeEls().forEach((el) =>
      run(el, [{ opacity: 1 }, { opacity: 0 }], {
        duration: 160,
        easing: "ease-in",
        fill: "forwards",
      }),
    );
    const scroller = scrollRef.current;
    if (scroller) {
      const sr = scroller.getBoundingClientRect();
      cullTiles(sr.top - ZOOM_MARGIN, sr.bottom + ZOOM_MARGIN);
    }
    // Hacia el centro de lo que se VE: el de la cuadrícula entera, con muchas
    // pestañas, quedaba muy abajo y todo se deslizaba hacia arriba.
    const origin = `50% ${(scroller?.scrollTop ?? 0) + (scroller?.clientHeight ?? 0) / 2}px`;
    run(
      gridRef.current,
      [
        { transformOrigin: origin, transform: "none", opacity: 1 },
        { transformOrigin: origin, transform: "scale(0.92)", opacity: 0.4 },
      ],
      { duration: 380, easing: ease().close, fill: "forwards" },
    );
    const grow = run(
      panel,
      [{ clipPath: `circle(${newFrom.r}px ${at})` }, { clipPath: `circle(${reach}px ${at})` }],
      { duration: 380, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: "forwards" },
    );
    const go = () => onNewTab();
    if (grow) grow.finished.then(go, go);
    else go();
    // Solo una vez por salida.
  }, [newFrom]);

  // "Cerrar las demás": antes las demás desaparecían de golpe; ahora encogen y
  // se funden como al cerrar una (y la que queda se desliza a su sitio).
  const closeOthersAnimated = () => {
    // Las fijadas se quedan (readingTabs.closeOthers): animarlas las dejaba
    // invisibles (fill "forwards") como huecos en la cuadrícula.
    const others = tabs.filter((t) => t.id !== activeId && !t.pinned);
    const outs = others.map((t) =>
      tileOf(t.id)?.animate(
        [
          { transform: "none", opacity: 1 },
          { transform: "scale(0.8)", opacity: 0 },
        ],
        { duration: EXIT_MS, easing: "ease-in", fill: "forwards" },
      ),
    );
    const done = () => {
      snapshotPositions();
      onCloseOthers();
    };
    if (reducedMotion() || outs.every((a) => !a)) done();
    else Promise.all(outs.map((a) => a?.finished)).then(done, done);
  };

  const leaveRef = useRef(leaveTo);
  leaveRef.current = leaveTo;
  const escRef = useRef<() => void>(() => {});
  escRef.current = () => {
    if (menuId) return;
    if (moreOpen) setMoreOpen(false);
    else if (selecting) exitSelect();
    else leaveTo(activeTab);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") escRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ── FLIP: al cerrar, fijar o reordenar, las demás se deslizan a su sitio ──
  const flipRef = useRef<Map<string, { x: number; y: number }> | null>(null);
  const snapshotPositions = () => {
    const grid = gridRef.current;
    if (!grid) return;
    const m = new Map<string, { x: number; y: number }>();
    grid.querySelectorAll<HTMLElement>("[data-tile]").forEach((c) => {
      if (c.dataset.id) m.set(c.dataset.id, { x: c.offsetLeft, y: c.offsetTop });
    });
    flipRef.current = m;
  };
  useIsoLayoutEffect(() => {
    const prev = flipRef.current;
    const grid = gridRef.current;
    flipRef.current = null;
    if (prev && grid && !reducedMotion()) {
      grid.querySelectorAll<HTMLElement>("[data-tile]").forEach((c) => {
        const id = c.dataset.id;
        if (!id || id === dragRef.current?.id) return;
        const before = prev.get(id);
        if (!before) return;
        const dx = before.x - c.offsetLeft;
        const dy = before.y - c.offsetTop;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        c.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
          duration: 420,
          easing: ease().soft,
        });
      });
    }
    placeDragged();
  }, [idsKey]);

  // ── Cerrar ──────────────────────────────────────────────────────────────
  const closeOne = (id: string) => {
    if (phaseRef.current !== "idle") return;
    haptic("light");
    const tile = tileOf(id);
    const a = tile?.animate(
      [
        { transform: "none", opacity: 1 },
        { transform: "scale(0.8)", opacity: 0 },
      ],
      { duration: EXIT_MS, easing: "ease-in", fill: "forwards" },
    );
    const done = () => {
      snapshotPositions();
      onCloseTab(id);
    };
    if (a && !reducedMotion()) a.finished.then(done, done);
    else done();
  };

  // Referencia estable para las tarjetas memoizadas (closeOne cambia cada render).
  const closeOneRef = useRef(closeOne);
  closeOneRef.current = closeOne;
  const [closeTile] = useState(() => (id: string) => closeOneRef.current(id));

  // ── Selección ───────────────────────────────────────────────────────────
  const exitSelect = () => {
    setSelecting(false);
    setSel([]);
  };
  const toggleSel = (id: string) => {
    haptic("light");
    setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };
  const closeSelected = () => {
    if (sel.length === 0) return;
    haptic("medium");
    const ids = [...sel];
    // Si se eligieron todas, la actual se queda (nunca cero pestañas).
    const closing =
      ids.length >= tabs.length && activeId ? ids.filter((id) => id !== activeId) : ids;
    const outs = closing.map((id) =>
      tileOf(id)?.animate(
        [
          { transform: "none", opacity: 1 },
          { transform: "scale(0.8)", opacity: 0 },
        ],
        { duration: EXIT_MS, easing: "ease-in", fill: "forwards" },
      ),
    );
    exitSelect();
    const done = () => {
      snapshotPositions();
      onCloseTabs(closing);
    };
    Promise.all(outs.map((a) => a?.finished)).then(done, done);
  };
  const pinSelected = () => {
    if (sel.length === 0) return;
    haptic("light");
    snapshotPositions();
    readingTabs.togglePinned(sel);
    exitSelect();
  };
  // De 2 a MAX_PARALLEL_COLUMNS pestañas: una columna cada una.
  const canParallel = sel.length >= 2 && sel.length <= MAX_PARALLEL_COLUMNS;
  const parallelSelected = () => {
    if (!canParallel) return;
    haptic("medium");
    // En el orden de la cuadrícula (izquierda → derecha, de arriba abajo).
    const picked = order.filter((id) => sel.includes(id)).map((id) => byId.get(id)!);
    leaveToParallel(picked);
  };

  // ── Mantener pulsada: levantar → arrastrar (reordenar) o soltar (opciones) ──
  const dragRef = useRef<{
    id: string;
    pointerId: number;
    offX: number;
    offY: number;
    x: number;
    y: number;
    sx: number;
    sy: number;
    moved: boolean;
    lastSwap: number;
    raf: number;
  } | null>(null);
  const pressRef = useRef<{
    id: string;
    x: number;
    y: number;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  // El "click" que sigue a levantar/arrastrar no debe abrir la pestaña.
  const suppressClickRef = useRef(false);
  const orderRef = useRef(order);
  orderRef.current = order;

  const placeDragged = () => {
    const d = dragRef.current;
    const grid = gridRef.current;
    const tile = d ? tileOf(d.id) : null;
    if (!d || !grid || !tile) return;
    const g = grid.getBoundingClientRect();
    tile.style.translate = `${d.x - d.offX - (g.left + tile.offsetLeft)}px ${
      d.y - d.offY - (g.top + tile.offsetTop)
    }px`;
  };
  const maybeSwap = () => {
    const d = dragRef.current;
    const grid = gridRef.current;
    if (!d || !grid || performance.now() - d.lastSwap < 220) return;
    let over: string | null = null;
    grid.querySelectorAll<HTMLElement>("[data-tile]").forEach((el) => {
      if (el.dataset.id === d.id) return;
      const r = el.querySelector("[data-thumb]")!.getBoundingClientRect();
      if (d.x > r.left && d.x < r.right && d.y > r.top && d.y < r.bottom) over = el.dataset.id!;
    });
    if (!over) return;
    // Fijadas y sueltas no se mezclan: las fijadas van siempre primero.
    if (!!byId.get(over)?.pinned !== !!byId.get(d.id)?.pinned) return;
    const cur = [...orderRef.current];
    const from = cur.indexOf(d.id);
    const to = cur.indexOf(over);
    if (from < 0 || to < 0) return;
    cur.splice(from, 1);
    cur.splice(to, 0, d.id);
    d.lastSwap = performance.now();
    haptic("light");
    snapshotPositions();
    setDragOrder(cur);
  };
  // Cerca de los bordes, la cuadrícula se desplaza sola mientras se arrastra.
  const autoScroll = () => {
    const d = dragRef.current;
    const scroller = scrollRef.current;
    if (!d || !scroller) return;
    const h = scroller.clientHeight;
    const top = 120;
    const bottom = h - 180;
    // Solo al ARRASTRAR: mantener pulsada una tarjeta cerca del borde (para
    // abrir sus opciones) desplazaba la cuadrícula sola sin mover el dedo.
    const v = !d.moved
      ? 0
      : d.y < top
        ? -((top - d.y) / top) * 14
        : d.y > bottom
          ? ((d.y - bottom) / 180) * 14
          : 0;
    if (v) {
      scroller.scrollTop += v;
      placeDragged();
      maybeSwap();
    }
    d.raf = requestAnimationFrame(autoScroll);
  };

  const lift = (id: string, e: { pointerId: number; x: number; y: number }) => {
    const tile = tileOf(id);
    if (!tile) return;
    const r = tile.getBoundingClientRect();
    dragRef.current = {
      id,
      pointerId: e.pointerId,
      offX: e.x - r.left,
      offY: e.y - r.top,
      x: e.x,
      y: e.y,
      sx: e.x,
      sy: e.y,
      moved: false,
      lastSwap: 0,
      raf: 0,
    };
    suppressClickRef.current = true;
    haptic("medium");
    tile.classList.add("tab-lifted");
    tile.animate([{ scale: 1 }, { scale: 1.05 }], {
      duration: 260,
      easing: ease().soft,
      fill: "forwards",
    });
    dragRef.current.raf = requestAnimationFrame(autoScroll);
  };

  const drop = () => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    cancelAnimationFrame(d.raf);
    const tile = tileOf(d.id);
    if (tile) {
      const t = tile.style.translate || "0px 0px";
      tile.style.translate = "";
      tile.getAnimations().forEach((a) => a.cancel());
      tile
        .animate(
          [
            { translate: t, scale: 1.05 },
            { translate: "0px 0px", scale: 1 },
          ],
          { duration: 420, easing: ease().soft },
        )
        .finished.then(
          () => tile.classList.remove("tab-lifted"),
          () => tile.classList.remove("tab-lifted"),
        );
    }
    if (d.moved) {
      readingTabs.reorderTabs(orderRef.current);
      setDragOrder(null);
    } else {
      // Pulsación larga sin mover: las opciones de la pestaña.
      setMenuId(d.id);
    }
  };

  const onGridPointerDown = (e: ReactPointerEvent) => {
    suppressClickRef.current = false;
    if (phaseRef.current !== "idle" || selecting || e.button > 0) return;
    const target = e.target as HTMLElement;
    if (target.closest("[data-x]")) return;
    const thumb = target.closest<HTMLElement>("[data-thumb]");
    const id = thumb?.closest<HTMLElement>("[data-tile]")?.dataset.id;
    if (!thumb || !id) return;
    const start = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
    if (pressRef.current) clearTimeout(pressRef.current.timer);
    pressRef.current = {
      id,
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        pressRef.current = null;
        try {
          thumb.setPointerCapture(start.pointerId);
        } catch {
          /* el puntero ya no existe */
        }
        lift(id, start);
      }, LIFT_MS),
    };
  };
  const onGridPointerMove = (e: ReactPointerEvent) => {
    const p = pressRef.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) {
      clearTimeout(p.timer);
      pressRef.current = null;
    }
    const d = dragRef.current;
    if (!d || e.pointerId !== d.pointerId) return;
    d.x = e.clientX;
    d.y = e.clientY;
    if (!d.moved && Math.hypot(d.x - d.sx, d.y - d.sy) > 6) d.moved = true;
    placeDragged();
    maybeSwap();
  };
  const onGridPointerUp = () => {
    if (pressRef.current) {
      clearTimeout(pressRef.current.timer);
      pressRef.current = null;
    }
    drop();
  };
  // Con una miniatura levantada, el dedo no desplaza la cuadrícula.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onTouchMove = (e: TouchEvent) => {
      // Al salir, tampoco: la ampliación se calculó con este desplazamiento.
      if ((dragRef.current || phaseRef.current === "leave") && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => el.removeEventListener("touchmove", onTouchMove);
  }, []);
  // La rueda, igual al salir (solo entonces: un oyente no pasivo de la rueda
  // haría esperar al hilo principal cada desplazamiento).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || phase !== "leave") return;
    const onWheel = (e: WheelEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [phase]);
  useEffect(
    () => () => {
      if (pressRef.current) clearTimeout(pressRef.current.timer);
      if (dragRef.current) cancelAnimationFrame(dragRef.current.raf);
    },
    [],
  );

  const onGridClick = (e: React.MouseEvent) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    const target = e.target as HTMLElement;
    if (target.closest("[data-x]")) return;
    const id = target.closest<HTMLElement>("[data-thumb]")?.closest<HTMLElement>("[data-tile]")
      ?.dataset.id;
    if (!id || phaseRef.current !== "idle") return;
    if (selecting) {
      toggleSel(id);
      return;
    }
    haptic("light");
    leaveTo(byId.get(id) ?? null);
  };
  const onGridKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    const id = target.closest<HTMLElement>("[data-tile]")?.dataset.id;
    if (!id || !target.hasAttribute("data-thumb") || phaseRef.current !== "idle") return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (selecting) toggleSel(id);
      else leaveTo(byId.get(id) ?? null);
    } else if ((e.key === "Delete" || e.key === "Backspace") && tabs.length > 1 && !selecting) {
      e.preventDefault();
      closeOne(id);
    } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault();
      setMenuId(id);
    }
  };

  const sortByRecent = () => {
    setMoreOpen(false);
    haptic("light");
    snapshotPositions();
    const sorted = [...tabs].sort(
      (a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt,
    );
    readingTabs.reorderTabs(sorted.map((t) => t.id));
  };

  const menuTab = menuId ? (byId.get(menuId) ?? null) : null;
  const k = sel.length;
  const allPinned = k > 0 && sel.every((id) => byId.get(id)?.pinned);
  const calm = phase !== "idle";
  const glassBtn = "tabs-glass press grid place-items-center rounded-full text-foreground";

  return (
    <div
      ref={rootRef}
      className="tabs-root fixed inset-0 z-[95] overflow-hidden"
      style={{ ["--cw" as string]: String(geo.tw) }}
      role="dialog"
      aria-modal="true"
      aria-label="Pestañas de lectura"
      onPointerDownCapture={skipOpen}
      onTouchStartCapture={skipOpen}
      onWheelCapture={skipOpen}
    >
      {/* Fondo opaco desde el primer cuadro: al abrir, la miniatura cubre la
          pantalla exacta y el fondo solo aparece a su alrededor al alejarse. */}
      <div
        className="tabs-backdrop absolute inset-0"
        style={{
          ["--page-bg" as string]: pageBg,
        }}
        aria-hidden="true"
      />

      <div
        ref={scrollRef}
        className="absolute inset-0 overflow-y-auto no-scrollbar"
        // Recibe los toques SIEMPRE (también al abrir y al salir): sin ellos,
        // el gesto se iba al lector de debajo. Al salir, el gesto no desplaza
        // (touch-action y los oyentes de arriba); los toques sobre las tarjetas
        // solo cuentan en reposo (phaseRef).
        style={{
          overscrollBehavior: "contain",
          touchAction: phase === "leave" ? "none" : undefined,
        }}
      >
        <div
          ref={gridRef}
          className="tab-grid relative grid select-none"
          data-calm={calm ? "" : undefined}
          data-selecting={selecting ? "" : undefined}
          onPointerDown={onGridPointerDown}
          onPointerMove={onGridPointerMove}
          onPointerUp={onGridPointerUp}
          onPointerCancel={onGridPointerUp}
          onClick={onGridClick}
          onKeyDown={onGridKeyDown}
          onContextMenu={(e) => {
            // Clic derecho (escritorio) = las opciones; en táctil, sin el menú
            // nativo de iOS al mantener pulsado.
            e.preventDefault();
            const id = (e.target as HTMLElement).closest<HTMLElement>("[data-tile]")?.dataset.id;
            if (id && !dragRef.current && phaseRef.current === "idle" && !selecting) {
              if (pressRef.current) clearTimeout(pressRef.current.timer);
              pressRef.current = null;
              if ((e.nativeEvent as PointerEvent).pointerType !== "touch") setMenuId(id);
            }
          }}
          style={{
            gridTemplateColumns: `repeat(${geo.cols}, ${geo.tw}px)`,
            justifyContent: "center",
            columnGap: 18,
            rowGap: 22,
            paddingTop: "calc(env(safe-area-inset-top) + 76px)",
            paddingBottom: "calc(env(safe-area-inset-bottom) + 170px)",
            // Siempre desplazable: así el gesto nunca llega al lector de debajo.
            minHeight: "calc(100% + 1px)",
            alignContent: "start",
            WebkitTouchCallout: "none",
            WebkitUserSelect: "none",
          }}
        >
          {order.map((id) => {
            const tab = byId.get(id)!;
            return (
              <TabTile
                key={id}
                tab={tab}
                geo={geo}
                active={id === activeId}
                selected={sel.includes(id)}
                selecting={selecting}
                closable={tabs.length > 1}
                withTail={id === tailId}
                pageBg={pageBg}
                fontStack={fontStack}
                eager={eagerIds.has(id)}
                onClose={closeTile}
              />
            );
          })}
        </div>
      </div>

      {/* Botones de arriba, sueltos y sin barra (como el de Safari): la
          cuadrícula pasa por debajo, sin título ni franja con fundido. Al
          seleccionar, el título dice cuántas van. */}
      <div
        className="tab-chrome pointer-events-none absolute inset-x-0 top-0 z-[4] flex items-center gap-2.5 px-4 pb-2.5 [&>button]:pointer-events-auto [&>button]:touch-none"
        style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}
      >
        <span className="size-11 shrink-0" />
        <span className="flex-1 text-center text-body-sm font-semibold text-foreground">
          {selecting && (
            <span className="tabs-glass inline-block rounded-full px-3.5 py-1.5">
              {k === 0 ? "Seleccionar" : k === 1 ? "1 seleccionada" : `${k} seleccionadas`}
            </span>
          )}
        </span>
        {selecting ? (
          <button
            onClick={() => {
              haptic("light");
              setSel(k === order.length ? [] : [...order]);
            }}
            className="tabs-glass press h-11 shrink-0 rounded-full px-4 text-body-sm font-semibold text-primary"
          >
            {k === order.length ? "Ninguna" : "Todas"}
          </button>
        ) : tabs.length > 1 ? (
          <button
            onClick={() => {
              haptic("light");
              setMoreOpen((o) => !o);
            }}
            aria-label="Más opciones"
            aria-expanded={moreOpen}
            className={glassBtn + " size-11 shrink-0"}
          >
            <MoreHorizontal className="size-5" />
          </button>
        ) : (
          <span className="size-11 shrink-0" />
        )}
      </div>
      {/* Página nueva que crece desde el "+" (ver leaveToNew). */}
      {newFrom && (
        <div
          ref={newPanelRef}
          aria-hidden="true"
          className="absolute inset-0 z-[8] bg-background"
          style={{ clipPath: `circle(${newFrom.r}px at ${newFrom.x}px ${newFrom.y}px)` }}
        />
      )}

      {moreOpen && (
        <>
          <div className="absolute inset-0 z-[5] touch-none" onClick={() => setMoreOpen(false)} />
          <div
            className="tabs-glass absolute right-4 z-[6] flex min-w-[220px] touch-none flex-col rounded-2xl p-1.5 animate-in fade-in zoom-in-95 origin-top-right duration-200"
            style={{ top: "calc(env(safe-area-inset-top) + 64px)" }}
          >
            <button
              onClick={sortByRecent}
              className="rounded-xl px-3 py-2.5 text-left text-callout font-medium text-foreground active:bg-foreground/10"
            >
              Ordenar por recientes
            </button>
            <button
              onClick={() => {
                setMoreOpen(false);
                haptic("light");
                closeOthersAnimated();
              }}
              className="rounded-xl px-3 py-2.5 text-left text-callout font-medium text-destructive active:bg-foreground/10"
            >
              Cerrar las demás
            </button>
          </div>
        </>
      )}

      {/* Barra inferior: "+", Seleccionar y Listo; al seleccionar, acciones
          para las elegidas. Flota sobre la cuadrícula con un velo (sin línea). */}
      <div
        aria-hidden="true"
        className="tab-chrome tabs-scrim pointer-events-none absolute inset-x-0 bottom-0 z-[3] h-[170px]"
        style={{ ["--page-bg" as string]: pageBg }}
      />
      {/* touch-none (aquí, en los botones de arriba y en el menú «Más»): un
          arrastre que empezaba sobre ellos no desplazaba nada del conmutador y
          se iba al LECTOR de debajo (lo movía sin verse). */}
      <div
        className="tab-chrome absolute inset-x-4 z-[4] flex touch-none flex-col gap-2.5"
        style={{ bottom: "calc(env(safe-area-inset-bottom) + 14px)" }}
      >
        {selecting ? (
          <>
            <div className="tabs-glass mx-auto rounded-full px-4 py-1.5 text-center font-display text-callout font-semibold text-foreground">
              {k === 0 ? (
                "Toca las pestañas que quieras"
              ) : k === 1 ? (
                <>
                  1 seleccionada{" "}
                  <span className="font-sans text-footnote font-medium text-muted-foreground">
                    · elige otra para Paralela
                  </span>
                </>
              ) : k > MAX_PARALLEL_COLUMNS ? (
                <>
                  {k} seleccionadas{" "}
                  <span className="font-sans text-footnote font-medium text-muted-foreground">
                    · máximo {MAX_PARALLEL_COLUMNS} para Paralela
                  </span>
                </>
              ) : (
                `${k} seleccionadas`
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <div className="tabs-glass flex h-[54px] flex-1 items-stretch rounded-full p-1">
                <button
                  onClick={closeSelected}
                  disabled={k === 0}
                  className="press flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-label font-semibold text-destructive disabled:opacity-35"
                >
                  <Trash2 className="size-[18px]" />
                  Cerrar{k ? ` (${k})` : ""}
                </button>
                <button
                  onClick={parallelSelected}
                  disabled={!canParallel}
                  className="press flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-label font-semibold text-foreground disabled:opacity-35"
                >
                  <Columns2 className="size-[18px]" />
                  Paralela
                </button>
                <button
                  onClick={pinSelected}
                  disabled={k === 0}
                  className="press flex flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-label font-semibold text-foreground disabled:opacity-35"
                >
                  <Pin className="size-[18px]" />
                  {allPinned ? "Soltar" : "Fijar"}
                </button>
              </div>
              <button
                onClick={() => {
                  haptic("light");
                  exitSelect();
                }}
                className="tabs-glass press h-[54px] shrink-0 rounded-full px-5 font-display text-headline font-semibold text-primary"
              >
                OK
              </button>
            </div>
          </>
        ) : (
          <>
            {tabs.length >= MAX_TABS && (
              <div className="tabs-glass mx-auto rounded-full px-3.5 py-1 text-center text-label font-medium text-muted-foreground">
                Al abrir otra se cerrará la más antigua
              </div>
            )}
            <div className="flex items-center gap-2.5">
              <button
                ref={plusRef}
                onClick={() => {
                  haptic("medium");
                  leaveToNew();
                }}
                aria-label="Abrir pestaña nueva"
                className={glassBtn + " size-[54px] shrink-0"}
              >
                <Plus className="size-[22px]" strokeWidth={2.2} />
              </button>
              <button
                onClick={() => {
                  haptic("light");
                  setSelecting(true);
                  setSel([]);
                }}
                className="tabs-glass press h-[54px] flex-1 rounded-full text-callout font-semibold text-foreground"
              >
                Seleccionar
              </button>
              <button
                onClick={() => {
                  haptic("light");
                  leaveTo(activeTab);
                }}
                aria-label="Volver al lector"
                className="tabs-glass press h-[54px] shrink-0 rounded-full px-5 font-display text-headline font-semibold text-primary"
              >
                Listo
              </button>
            </div>
          </>
        )}
      </div>

      {menuTab && (
        <TabActionsSheet
          tab={menuTab}
          closable={tabs.length > 1}
          onCloseTab={closeOne}
          onDismiss={() => setMenuId(null)}
        />
      )}
      <span className="sr-only" aria-live="polite">
        {selecting && k > 0 ? `${k} seleccionadas` : ""}
      </span>
    </div>
  );
}
