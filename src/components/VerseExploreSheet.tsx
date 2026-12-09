import { publicOrigin } from "@/lib/native-share";
import { useState, useRef, useCallback } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useSheetExit } from "@/hooks/useSheetExit";
import { useEscToClose, useStudyDock } from "@/lib/study-dock";
import { attachVerticalDrag, scrollGuardRef, shouldClose, shouldOpen } from "@/lib/sheet-physics";
import { SheetClose } from "@/components/ui/bottom-sheet";
import {
  Sparkles,
  BookOpen,
  Key,
  ArrowRight,
  Loader2,
  Share2,
  ChevronDown,
  Users,
  Flag,
} from "lucide-react";
import { ReportSheet } from "@/components/community/ModerationSheets";
import { rateLimitMessage } from "@/lib/rate-limit-message";
import { Segmented } from "@/components/ui/segmented";
import { ShareStudySheet, type StudyCard } from "@/components/ShareStudySheet";
import { getVersion, parseReference, type BibleVersionId } from "@/lib/bible";
import {
  exploreVerse,
  explorePeople,
  type ExplorePerson,
  type VerseAnalysis,
} from "@/lib/explore.functions";
import { useOpenPassage } from "@/hooks/useOpenPassage";
import { ensureUser, GuestSignInError } from "@/lib/guest";
import { quoteScripture } from "@/lib/utils";

type Props = {
  open: boolean;
  onClose: () => void;
  book: string;
  chapter: number;
  verse: number;
  version: string;
  verseText: string;
  reference: string;
};

type Tab = "meaning" | "keywords" | "context";

const TABS: { id: Tab; label: string; icon: typeof Sparkles }[] = [
  { id: "meaning", label: "Significado", icon: Sparkles },
  { id: "keywords", label: "Palabras clave", icon: Key },
  { id: "context", label: "Contexto", icon: ArrowRight },
];

// ─── Font size (mismo patrón que "Comparar versiones") ──────────────────────
const LS_FONT_SIZE = "manantial.exploreFontSize";
const FONT_MIN = 13;
const FONT_MAX = 22;
// Igual que el cuerpo de los devocionales (17px): 15px se leía pequeño. Solo
// afecta a quien no haya ajustado el tamaño a mano (el elegido se guarda en
// LS_FONT_SIZE y se conserva).
const FONT_DEFAULT = 17;

function loadFontSize(): number {
  try {
    const v = localStorage.getItem(LS_FONT_SIZE);
    const n = v !== null ? Number(JSON.parse(v)) : FONT_DEFAULT;
    return Number.isFinite(n) ? Math.min(FONT_MAX, Math.max(FONT_MIN, n)) : FONT_DEFAULT;
  } catch {
    return FONT_DEFAULT;
  }
}

// Pill A− / A+ para agrandar o disminuir la lectura del análisis.
function FontBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="icon-raised h-[30px] px-2.5 rounded-xl text-foreground text-footnote font-semibold select-none"
    >
      {label}
    </button>
  );
}

export function VerseExploreSheet({
  open,
  onClose,
  book,
  chapter,
  verse,
  version,
  verseText,
  reference,
}: Props) {
  const [tab, setTab] = useState<Tab>("meaning");
  const [fontSize, setFontSize] = useState<number>(loadFontSize);
  // Tarjeta que se está compartiendo (palabra clave o significado). Se arma con
  // lo que ya está en memoria: el análisis cargado y el versículo en la versión
  // que se está leyendo — compartir no hace ninguna llamada de red.
  const [shareCard, setShareCard] = useState<StudyCard | null>(null);
  const [reporting, setReporting] = useState(false);
  const doExplore = useServerFn(exploreVerse);

  const changeFontSize = useCallback((delta: number) => {
    setFontSize((prev) => {
      const next = Math.min(FONT_MAX, Math.max(FONT_MIN, prev + delta));
      try {
        localStorage.setItem(LS_FONT_SIZE, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  // Salida animada común (la hoja baja y el velo se apaga), como el resto.
  const sheet = useSheetExit(onClose);
  const { dismiss } = sheet;
  // El callback del ref es ESTABLE: usa estos refs para llamar siempre a lo actual.
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;
  const settleRef = useRef<(offset: number) => void>(() => {});
  // Dos posiciones, como las hojas de iOS: MEDIANA (abre así, se ve el lector
  // detrás) y GRANDE (para los textos largos). La hoja mide siempre lo de la
  // grande y la mediana es la misma hoja bajada (translateY = offset): moverse
  // entre ellas es solo transform. `hidden` = cuánto queda fuera de pantalla en
  // la mediana; un espaciador de ese alto al final encoge la zona que se
  // desplaza para que el final del texto no quede escondido abajo.
  const detents = useRef({ large: 0, medium: 0 });
  const offsetRef = useRef(0); // posición en reposo (0 = grande)
  const [hidden, setHidden] = useState(0);

  // Callback ESTABLE (identidad fija): un ref inline se re-ejecuta en cada
  // render (cambio de pestaña, llegada del análisis…) y relanzaba la animación
  // de entrada — el sheet "saltaba" hasta abajo y volvía a subir cada vez.
  // Con useCallback la animación corre solo al montar de verdad.
  const sheetRefCallback = useCallback((el: HTMLDivElement | null) => {
    if (!el) {
      // cleanup al desmontar — antes de soltar la referencia, o el listener
      // de visibilitychange quedaría huérfano.
      (sheetRef.current as any)?.__removeVisibility?.();
      sheetRef.current = null;
      return;
    }
    sheetRef.current = el;
    // Altura CONGELADA en píxeles en el momento de abrir: las unidades vh/dvh
    // de iOS se recalculan cuando el viewport cambia (volver del fondo, barras
    // de Safari) y el sheet se redimensionaba solo, saltando. Un valor en px
    // no se mueve jamás mientras el sheet está abierto.
    const viewportH = window.visualViewport?.height ?? window.innerHeight;
    const large = Math.round(viewportH * 0.9);
    const medium = Math.round(viewportH * 0.64);
    detents.current = { large, medium };
    offsetRef.current = large - medium;
    setHidden(large - medium);
    el.style.height = `${large}px`;
    el.style.willChange = "transform";
    el.style.transform = "translateY(100%)";
    el.style.transition = "none";
    // Doble rAF: asegura que el estado inicial (abajo) se pinte antes de armar
    // la transición — con uno solo, iOS a veces la omite y el sheet aparece de
    // golpe en vez de deslizarse.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        el.style.transition = "transform 0.38s cubic-bezier(0.16,1,0.3,1)";
        el.style.transform = `translateY(${offsetRef.current}px)`;
      });
    });
    // Al volver del segundo plano en PWA el viewport puede redimensionarse
    // momentáneamente y saltar el sheet; lo anclamos de vuelta a su posición.
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        el.style.transition = "none";
        el.style.transform = `translateY(${offsetRef.current}px)`;
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    // Arrastre desde CUALQUIER parte (física común, sheet-physics.ts): si lo
    // tocado no está desplazado. Hacia arriba solo desde la mediana.
    const detach = attachVerticalDrag(el, {
      canGoUp: () => offsetRef.current > 0,
      onStart: () => {
        el.style.transition = "none";
      },
      onMove: (dy) => {
        let y = offsetRef.current + dy;
        // Por encima de la grande, resistencia (como iOS): se estira poco.
        if (y < 0) y = -Math.sqrt(-y) * 2;
        el.style.transform = `translateY(${y}px)`;
        // Al subir desde la mediana se destapa el final del texto.
        if (dy < 0) setHidden(0);
      },
      onEnd: (dy, speed) => {
        const { large, medium } = detents.current;
        const mid = large - medium;
        const from = offsetRef.current;
        if (from === mid && shouldClose(dy, speed)) {
          dismissRef.current();
          return;
        }
        if (shouldOpen(dy, speed)) settleRef.current(0);
        else if (from === 0 && shouldClose(dy, speed)) settleRef.current(mid);
        else settleRef.current(from);
      },
    });
    (el as any).__removeVisibility = () => {
      document.removeEventListener("visibilitychange", onVisibility);
      detach();
    };
    // sheet.panelRef es un ref estable (useRef): no hace falta en las deps.
  }, []);

  // Lleva la hoja a una posición en reposo (0 = grande).
  const settle = useCallback((offset: number) => {
    const el = sheetRef.current;
    if (!el) return;
    offsetRef.current = offset;
    el.style.transition = "transform 0.42s cubic-bezier(0.32,0.72,0,1)";
    el.style.transform = `translateY(${offset}px)`;
    // Al subir, la zona de texto crece YA (se destapa al subir la hoja); al
    // bajar, se encoge al terminar (si no, el texto se recorta antes de bajar).
    if (offset === 0) setHidden(0);
    else window.setTimeout(() => offsetRef.current === offset && setHidden(offset), 380);
  }, []);
  settleRef.current = settle;

  const query = useQuery<VerseAnalysis>({
    queryKey: ["explore", book, chapter, verse, version],
    // El servidor exige sesión (guarda el análisis en caché y así la IA no queda
    // abierta a cualquiera). Con la cuenta OPCIONAL el lector puede no tener
    // sesión: se crea el invitado al vuelo (ensureUser), como al subrayar.
    queryFn: async () => {
      try {
        await ensureUser();
      } catch (err) {
        if (err instanceof GuestSignInError) {
          throw new Error(
            "No se pudo iniciar la sesión de invitado. Revisa tu conexión o inicia sesión desde el Perfil.",
          );
        }
        throw err;
      }
      // fetch propio: la IA puede probar varios modelos (hasta 25 s cada uno) y el
      // tope global de 25 s de las funciones del servidor la cortaría.
      return doExplore({
        data: { book, chapter, verse, version, verseText, reference },
        fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
      });
    },
    enabled: open,
    staleTime: Infinity,
    retry: 1,
  });

  // Personajes de análisis guardados ANTES de existir esa sección: se piden
  // aparte y solo al abrir «Contexto» (no gastar IA si nadie los mira).
  const doPeople = useServerFn(explorePeople);
  const needsPeople = !!query.data && query.data.context.peopleV == null;
  const peopleQ = useQuery<ExplorePerson[]>({
    queryKey: ["explore-people", book, chapter, verse],
    queryFn: () =>
      doPeople({
        data: { book, chapter, verse, version, verseText, reference },
        fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
      }),
    enabled: open && needsPeople && tab === "context",
    staleTime: Infinity,
    retry: 1,
  });
  const people = needsPeople ? peopleQ.data : query.data?.context.people;
  const peopleLoading = needsPeople && !peopleQ.data && !peopleQ.isError;

  // Las citas de un personaje se abren como SALTO (la lectura sigue en su
  // pestaña, con «Volver»), igual que una referencia cruzada.
  // PC ancho: panel acoplado a la derecha, sin tapar el texto (study-dock.ts).
  const docked = useStudyDock(open);
  useEscToClose(sheet.scrimRef, dismiss, open);

  const { open: openPassage } = useOpenPassage();
  const openRef = (r: { slug: string; chapter: number; verse?: number }) => {
    dismiss();
    openPassage({ book: r.slug, chapter: r.chapter, verse: r.verse ?? null });
  };

  if (!open) return null;

  return (
    <div
      // Ningún gesto sobre la capa desplaza la página de detrás (iOS).
      ref={scrollGuardRef}
      data-docked={docked ? "" : undefined}
      className="fixed inset-0 z-[95] flex items-end justify-center md:pl-16 lg:pl-60"
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss();
      }}
    >
      {/* Backdrop */}
      <div
        ref={sheet.scrimRef}
        className="sheet-scrim absolute inset-0"
        onClick={() => dismiss()}
      />

      {/* Sheet — altura fija (congelada en px al abrir, ver sheetRefCallback):
          cada pestaña tiene contenido de largo distinto y con altura al
          contenido el borde superior saltaba en cada cambio. max-h-full cubre
          el caso de rotar a horizontal con el sheet abierto. */}
      <div
        ref={sheetRefCallback}
        data-dock-panel
        className="relative w-full max-w-[430px] md:max-w-[560px] bg-background rounded-t-2xl shadow-2xl flex flex-col max-h-full"
        style={{ touchAction: "pan-x" }}
      >
        {/* Asa: arrastrar = subir/bajar/cerrar; tocar = mediana ↔ grande */}
        <div
          data-grabber
          className="flex justify-center pt-3 pb-1 cursor-grab active:cursor-grabbing"
          onClick={() => {
            const { large, medium } = detents.current;
            settle(offsetRef.current === 0 ? large - medium : 0);
          }}
        >
          <span className="sheet-grabber-bar" />
        </div>

        {/* Header */}
        <div className="px-5 pb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 mb-0.5">
              <Sparkles className="size-4 text-primary shrink-0" />
              <span className="text-xs font-semibold text-primary uppercase tracking-wide">
                Explorar versículo
              </span>
            </div>
            <p className="text-sm font-medium text-foreground truncate">{reference}</p>
          </div>
          <SheetClose onClick={() => dismiss()} />
        </div>

        {/* Verse preview + control de tamaño de letra (A− / A+) */}
        <div className="px-5 mb-3 flex items-center gap-3">
          <p className="flex-1 min-w-0 text-sm text-foreground/90 leading-snug line-clamp-2">
            {quoteScripture(verseText)}
          </p>
          <div className="flex items-center gap-1.5 shrink-0">
            <FontBtn label="A−" onClick={() => changeFontSize(-1)} />
            <FontBtn label="A+" onClick={() => changeFontSize(1)} />
          </div>
        </div>

        {/* Tabs */}
        <div className="px-5 mb-4">
          <Segmented
            size="sm"
            label="Explorar"
            value={tab}
            onChange={setTab}
            options={TABS.map(({ id, label }) => ({ id, label }))}
          />
        </div>

        {/* Content — la key remonta el contenedor al cambiar de pestaña o al
            llegar el análisis: el scroll vuelve arriba y el contenido nuevo
            entra con un fundido corto en vez de intercambiarse a lo seco. */}
        <div
          key={`${tab}-${query.status}`}
          className="flex-1 overflow-y-auto overscroll-contain px-5 pb-8 animate-tab-in"
        >
          {query.isLoading && (
            <div className="flex h-full flex-col items-center justify-center gap-3">
              <Loader2 className="size-6 text-primary animate-spin" />
              <p className="text-sm text-muted-foreground text-center">
                Analizando versículo con IA…
              </p>
            </div>
          )}

          {query.isError && (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm text-destructive font-medium">No se pudo generar el análisis</p>
              <p className="text-xs text-muted-foreground">
                {rateLimitMessage(query.error) ??
                  (query.error as Error)?.message ??
                  "Error desconocido"}
              </p>
              <button
                onClick={() => query.refetch()}
                className="mt-3 text-xs text-primary underline underline-offset-2"
              >
                Reintentar
              </button>
            </div>
          )}

          {query.data && tab === "meaning" && (
            <MeaningTab
              meaning={query.data.meaning}
              fontSize={fontSize}
              onShare={() => setShareCard({ kind: "meaning", text: query.data.meaning })}
            />
          )}
          {query.data && tab === "keywords" && (
            <KeywordsTab
              keywords={query.data.keywords}
              fontSize={fontSize}
              onShare={(kw) => setShareCard({ kind: "keyword", ...kw })}
            />
          )}
          {query.data && tab === "context" && (
            <ContextTab
              context={query.data.context}
              people={people ?? []}
              peopleLoading={peopleLoading}
              fontSize={fontSize}
              onOpenRef={openRef}
            />
          )}
        </div>

        {/* Pie: aviso de IA (puede equivocarse) y «Reportar» (App Store). */}
        {query.data && (
          <div className="px-5 pb-5 pt-2 border-t border-border/40 flex items-start gap-2">
            <BookOpen className="size-3 mt-0.5 shrink-0 text-muted-foreground/60" />
            <span className="flex-1 text-2xs leading-snug text-muted-foreground/70">
              Generado con IA: puede contener errores y no sustituye la lectura de la Biblia.
            </span>
            <button
              type="button"
              onClick={() => setReporting(true)}
              className="shrink-0 -my-1 py-1 flex items-center gap-1 text-2xs font-semibold text-muted-foreground hover:text-destructive"
            >
              <Flag className="size-3" strokeWidth={2} /> Reportar respuesta
            </button>
          </div>
        )}
        {/* Lo que queda fuera de pantalla en la posición mediana. */}
        <div aria-hidden="true" className="shrink-0" style={{ height: docked ? 0 : hidden }} />
      </div>

      {reporting && query.data && (
        <ReportSheet
          type="ai_answer"
          targetId={`${book}.${chapter}.${verse}:${tab}`}
          snapshot={analysisText(query.data, tab, people ?? [])}
          context={{
            reference,
            version,
            section: TABS.find((t) => t.id === tab)?.label ?? tab,
          }}
          onClose={() => setReporting(false)}
        />
      )}

      {shareCard && (
        <ShareStudySheet
          open
          onClose={() => setShareCard(null)}
          card={shareCard}
          verseText={verseText}
          reference={reference}
          versionLabel={getVersion(version as BibleVersionId)?.short ?? version.toUpperCase()}
          link={`${publicOrigin()}/biblia/${book}/${chapter}?verse=${verse}`}
        />
      )}
    </div>
  );
}

/** Botón discreto de compartir (esquina de cada tarjeta del análisis). */
function ShareBtn({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-primary/10 text-primary text-caption font-semibold active:scale-95 transition"
    >
      <Share2 className="size-3" />
      Compartir
    </button>
  );
}

function MeaningTab({
  meaning,
  fontSize,
  onShare,
}: {
  meaning: string;
  fontSize: number;
  onShare: () => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 mb-4">
        <Sparkles className="size-4 text-primary shrink-0" />
        <h3 className="flex-1 text-sm font-semibold text-foreground">Significado</h3>
        <ShareBtn onClick={onShare} label="Compartir el significado" />
      </div>
      <p style={{ fontSize }} className="text-foreground/90 leading-relaxed">
        {meaning}
      </p>
    </div>
  );
}

type Keyword = { word: string; original: string; strong: string; meaning: string };

function KeywordsTab({
  keywords,
  fontSize,
  onShare,
}: {
  keywords: Keyword[];
  fontSize: number;
  onShare: (kw: Keyword) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 mb-2">
        <Key className="size-4 text-primary shrink-0" />
        <h3 className="text-sm font-semibold text-foreground">Palabras clave</h3>
      </div>
      <p className="text-xs text-muted-foreground leading-relaxed mb-4">
        Derivadas directamente del texto hebreo o griego original, sin depender de ninguna
        traducción. La versión que lees no influye en este análisis.
      </p>
      {keywords.map((kw, i) => (
        <div key={i} className="rounded-xl border border-border/60 p-4 space-y-2">
          <div className="flex items-baseline justify-between gap-2 flex-wrap">
            <span style={{ fontSize: fontSize + 1 }} className="font-semibold text-foreground">
              {kw.word}
            </span>
            <div className="flex items-center gap-2">
              {kw.original && (
                <span className="text-sm text-muted-foreground font-mono">{kw.original}</span>
              )}
              {kw.strong && (
                <span className="text-2xs font-mono bg-primary/10 text-primary px-1.5 py-0.5 rounded-md">
                  {kw.strong}
                </span>
              )}
            </div>
          </div>
          <p style={{ fontSize }} className="text-foreground/80 leading-relaxed">
            {kw.meaning}
          </p>
          <div className="flex justify-end pt-1">
            <ShareBtn onClick={() => onShare(kw)} label={`Compartir la palabra ${kw.word}`} />
          </div>
        </div>
      ))}
    </div>
  );
}

type ParsedRef = { slug: string; chapter: number; verse?: number };

function ContextTab({
  context,
  people,
  peopleLoading,
  fontSize,
  onOpenRef,
}: {
  context: { before: string; theme: string; historical?: string; application: string };
  people: ExplorePerson[];
  peopleLoading: boolean;
  fontSize: number;
  onOpenRef: (r: ParsedRef) => void;
}) {
  const section = (label: string, text: string) => (
    <div key={label} className="space-y-1.5">
      <p className="text-caption font-semibold uppercase tracking-widest text-muted-foreground">
        {label}
      </p>
      <p style={{ fontSize }} className="text-foreground/90 leading-relaxed">
        {text}
      </p>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 mb-4">
        <ArrowRight className="size-4 text-primary shrink-0" />
        <h3 className="text-sm font-semibold text-foreground">Contexto</h3>
      </div>
      {section("Contexto anterior", context.before)}
      {section("Tema del pasaje", context.theme)}
      {/* Personajes: entre el tema (de qué va) y el trasfondo (la época).
          Solo si el versículo nombra a alguien. */}
      {(peopleLoading || people.length > 0) && (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-caption font-semibold uppercase tracking-widest text-muted-foreground">
            <Users className="size-3.5" aria-hidden="true" />
            Personajes
          </p>
          {peopleLoading ? (
            <div
              className="rounded-xl border border-border/60 p-4 space-y-2"
              aria-label="Buscando personajes"
            >
              <div className="h-4 w-28 rounded-full bg-muted/60 animate-pulse" />
              <div className="h-3 w-full rounded-full bg-muted/40 animate-pulse" />
            </div>
          ) : (
            people.map((p, i) => (
              <PersonCard
                key={`${p.name}-${i}`}
                person={p}
                fontSize={fontSize}
                onOpenRef={onOpenRef}
              />
            ))
          )}
        </div>
      )}
      {context.historical && section("Trasfondo histórico", context.historical)}
      {section("Aplicación", context.application)}
    </div>
  );
}

/** Tarjeta de un personaje: nombre + quién es; al tocar, su historia y citas. */
function PersonCard({
  person,
  fontSize,
  onOpenRef,
}: {
  person: ExplorePerson;
  fontSize: number;
  onOpenRef: (r: ParsedRef) => void;
}) {
  const [open, setOpen] = useState(false);
  // Solo las citas que se reconocen como referencia de verdad (libro y capítulo
  // existentes): una mal escrita por la IA no se ofrece.
  const refs = (person.refs ?? [])
    .map((label) => ({ label, ref: parseReference(label) }))
    .filter((r): r is { label: string; ref: ParsedRef } => !!r.ref);
  const expandable = !!person.story || refs.length > 0;
  return (
    <div className="rounded-xl border border-border/60">
      <button
        type="button"
        onClick={() => expandable && setOpen((o) => !o)}
        aria-expanded={expandable ? open : undefined}
        className="w-full text-left p-4 flex items-start gap-3"
      >
        <div className="flex-1 min-w-0 space-y-1">
          <p style={{ fontSize: fontSize + 1 }} className="font-semibold text-foreground">
            {person.name}
          </p>
          <p style={{ fontSize }} className="text-foreground/80 leading-relaxed">
            {person.who}
          </p>
        </div>
        {expandable && (
          <ChevronDown
            aria-hidden="true"
            className={
              "size-4 mt-1 shrink-0 text-muted-foreground transition-transform duration-200 " +
              (open ? "rotate-180" : "")
            }
          />
        )}
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3 animate-in fade-in duration-200">
          {person.story && (
            <p style={{ fontSize }} className="text-foreground/80 leading-relaxed">
              {person.story}
            </p>
          )}
          {refs.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {refs.map(({ label, ref }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => onOpenRef(ref)}
                  className="chip h-8 px-3 rounded-full text-footnote font-semibold"
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Texto de la pestaña que se reporta (copia para el admin). */
function analysisText(a: VerseAnalysis, tab: Tab, people: unknown[]): string {
  if (tab === "meaning") return a.meaning.slice(0, 4000);
  if (tab === "keywords")
    return a.keywords
      .map((k) => `${k.word} (${k.original}, ${k.strong}): ${k.meaning}`)
      .join("\n")
      .slice(0, 4000);
  return JSON.stringify({ ...a.context, people }).slice(0, 4000);
}
