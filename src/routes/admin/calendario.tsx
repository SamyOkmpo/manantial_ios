import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { BookOpen, Check, PenLine, Quote, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { BOOKS_BY_SLUG } from "@/lib/bible";
import { localDayKey } from "@/lib/day";
import { quoteScripture } from "@/lib/utils";
import { useVerseLookup } from "@/lib/verse-lookup";
import {
  DevotionalEditorSheet,
  clearLocalDevotionalDraft,
} from "@/components/DevotionalEditorSheet";
import {
  type Devotional,
  DevotionalBadge,
  EMPTY_DEVOTIONAL,
  devotionalStatus,
  liveDevotionalId,
  toDraft,
  useDevotionalMutations,
  useDevotionals,
} from "@/components/admin/devotionals";

// Diario → Calendario (nov. 2026): todo lo de un día en un sitio. Cada día
// muestra sus tres piezas (versículo, frase, devocional); lo que falta se ve
// en ámbar. Tocar un día abre UNA hoja para completarlo entero.

const db = supabase as any;

export const Route = createFileRoute("/admin/calendario")({
  head: () => ({ meta: [{ title: "Calendario · Admin · Manantial" }] }),
  component: CalendarioPage,
});

type ScheduledVerse = {
  id: string;
  scheduled_date: string;
  slug: string;
  chapter: number;
  verse: number;
};
type ScheduledPhrase = { id: string; scheduled_date: string; phrase: string };

const PAGE = 14;
const WEEK = 7;

function addDays(key: string, n: number) {
  const [y, m, d] = key.split("-").map(Number);
  return localDayKey(new Date(y, m - 1, d + n));
}
function verseLabel(v: { slug: string; chapter: number; verse: number }) {
  return `${BOOKS_BY_SLUG[v.slug]?.name ?? v.slug} ${v.chapter}:${v.verse}`;
}
const DOW = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const DOW_LONG = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];
function dateOf(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function longDate(key: string) {
  const d = dateOf(key);
  const s = `${DOW_LONG[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
  return s[0].toUpperCase() + s.slice(1);
}

function useScheduled(from: string) {
  const versesQ = useQuery({
    // Clave propia (más corta que la de «Listas»): comparten prefijo para que
    // invalidar ["scheduled-daily-verses"] refresque las dos.
    queryKey: ["scheduled-daily-verses", "calendar"],
    queryFn: async () => {
      const { data, error } = await db
        .from("scheduled_daily_verses")
        .select("id, scheduled_date, slug, chapter, verse")
        .order("scheduled_date", { ascending: true });
      if (error) throw error;
      return (data ?? []) as ScheduledVerse[];
    },
  });
  const phrasesQ = useQuery({
    queryKey: ["scheduled-daily-inspirations", "from", from],
    queryFn: async () => {
      const { data, error } = await db
        .from("scheduled_daily_inspirations")
        .select("id, scheduled_date, phrase")
        .gte("scheduled_date", from)
        .order("scheduled_date", { ascending: true });
      if (error) throw error;
      return (data ?? []) as ScheduledPhrase[];
    },
  });
  return { versesQ, phrasesQ };
}

function CalendarioPage() {
  const today = localDayKey();
  const [shown, setShown] = useState(PAGE);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const { versesQ, phrasesQ } = useScheduled(today);
  const devosQ = useDevotionals();

  const verseByDay = useMemo(
    () => new Map((versesQ.data ?? []).map((v) => [v.scheduled_date, v])),
    [versesQ.data],
  );
  const phraseByDay = useMemo(
    () => new Map((phrasesQ.data ?? []).map((p) => [p.scheduled_date, p])),
    [phrasesQ.data],
  );
  const devos = useMemo(() => devosQ.data ?? [], [devosQ.data]);
  const liveId = liveDevotionalId(devos, today);
  // El devocional de cada día: el publicado con esa fecha. Hoy, el que de
  // verdad está en Inicio (puede ser uno de días anteriores).
  const devoByDay = useMemo(() => {
    const m = new Map<string, Devotional>();
    for (const d of devos) if (d.published_date && d.is_published) m.set(d.published_date, d);
    const live = devos.find((d) => d.id === liveId);
    if (live && !m.has(today)) m.set(today, live);
    return m;
  }, [devos, liveId, today]);

  const days = Array.from({ length: shown }, (_, i) => addDays(today, i));
  const loading = versesQ.isLoading || phrasesQ.isLoading || devosQ.isLoading;
  const failed = versesQ.isError || phrasesQ.isError || devosQ.isError;

  const missing = { devo: 0, verse: 0, phrase: 0 };
  for (const k of days.slice(0, WEEK)) {
    if (!devoByDay.has(k)) missing.devo++;
    if (!verseByDay.has(k)) missing.verse++;
    if (!phraseByDay.has(k)) missing.phrase++;
  }
  const parts = [
    missing.devo && `${missing.devo} ${missing.devo === 1 ? "devocional" : "devocionales"}`,
    missing.verse && `${missing.verse} ${missing.verse === 1 ? "versículo" : "versículos"}`,
    missing.phrase && `${missing.phrase} ${missing.phrase === 1 ? "frase" : "frases"}`,
  ].filter(Boolean) as string[];

  return (
    <div className="space-y-4">
      <h2 className="font-display italic text-2xl text-foreground">Calendario</h2>

      {failed ? (
        <p className="text-sm text-muted-foreground">No se pudo cargar. Prueba de nuevo.</p>
      ) : loading ? (
        <div className="space-y-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-[92px] rounded-2xl bg-muted/50 animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {parts.length > 0 ? (
            <div className="rounded-2xl px-4 py-3 text-sm bg-warning/10 ring-1 ring-inset ring-warning/30">
              <span className="font-semibold text-warning">Faltan en los próximos 7 días:</span>{" "}
              {parts.join(", ")}.
            </div>
          ) : (
            <div className="rounded-2xl px-4 py-3 text-sm bg-success/10 ring-1 ring-inset ring-success/30">
              <span className="font-semibold text-success">Semana completa.</span> Todo programado
              para los próximos 7 días.
            </div>
          )}

          <div className="space-y-2">
            {days.map((k, i) => (
              <DayRow
                key={k}
                day={k}
                isToday={i === 0}
                verse={verseByDay.get(k)}
                phrase={phraseByDay.get(k)}
                devo={devoByDay.get(k)}
                onOpen={() => setOpenDay(k)}
              />
            ))}
          </div>
          <Button variant="outline" className="w-full" onClick={() => setShown((n) => n + PAGE)}>
            Ver 14 días más
          </Button>
        </>
      )}

      {openDay && (
        <DaySheet
          key={openDay}
          day={openDay}
          today={today}
          verse={verseByDay.get(openDay)}
          phrase={phraseByDay.get(openDay)}
          devo={devoByDay.get(openDay)}
          devos={devos}
          liveId={liveId}
          pastVerses={versesQ.data ?? []}
          onClose={() => setOpenDay(null)}
        />
      )}
    </div>
  );
}

function DayRow({
  day,
  isToday,
  verse,
  phrase,
  devo,
  onOpen,
}: {
  day: string;
  isToday: boolean;
  verse?: ScheduledVerse;
  phrase?: ScheduledPhrase;
  devo?: Devotional;
  onOpen: () => void;
}) {
  const d = dateOf(day);
  return (
    <button
      onClick={onOpen}
      className={
        "w-full text-left flex gap-3 rounded-2xl bg-card ring-1 px-3.5 py-3 transition active:scale-[0.99] " +
        (isToday ? "ring-primary/50" : "ring-border")
      }
    >
      <div className="w-10 shrink-0 text-center leading-tight pt-0.5">
        <span
          className={
            "block text-2xs uppercase tracking-label font-semibold " +
            (isToday ? "text-primary" : "text-muted-foreground")
          }
        >
          {isToday ? "Hoy" : DOW[d.getDay()]}
        </span>
        <span className="block text-xl font-semibold text-foreground tabular-nums">
          {d.getDate()}
        </span>
      </div>
      <div className="flex-1 min-w-0 space-y-1">
        <Slot label="Versículo" value={verse ? verseLabel(verse) : null} />
        <Slot label="Frase" value={phrase ? `«${phrase.phrase}»` : null} />
        <Slot label="Devocional" value={devo?.title ?? null} />
      </div>
    </button>
  );
}

function Slot({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex items-center gap-2 min-w-0 text-footnote">
      {value ? (
        <span className="grid place-items-center size-4 shrink-0 rounded-full bg-success/15 text-success">
          <Check className="size-2.5" strokeWidth={3.5} />
        </span>
      ) : (
        <span className="size-4 shrink-0 rounded-full border-[1.5px] border-dashed border-muted-foreground/60" />
      )}
      <span className="w-[68px] shrink-0 text-muted-foreground">{label}</span>
      <span
        className={"truncate min-w-0 " + (value ? "text-foreground" : "text-warning font-medium")}
      >
        {value ?? "Falta"}
      </span>
    </div>
  );
}

// ── Hoja del día ─────────────────────────────────────────────────────────────

function DaySheet({
  day,
  today,
  verse,
  phrase,
  devo,
  devos,
  liveId,
  pastVerses,
  onClose,
}: {
  day: string;
  today: string;
  verse?: ScheduledVerse;
  phrase?: ScheduledPhrase;
  devo?: Devotional;
  devos: Devotional[];
  liveId: string | null;
  pastVerses: ScheduledVerse[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [refText, setRefText] = useState(verse ? verseLabel(verse) : "");
  const [phraseText, setPhraseText] = useState(phrase?.phrase ?? "");
  const [chosen, setChosen] = useState<Devotional | null>(null);
  const [useDevoVerse, setUseDevoVerse] = useState(false);
  const [editor, setEditor] = useState<{ devo: Devotional | null } | null>(null);
  // El Inicio muestra UN versículo: con un rango se usa el primero (y se avisa).
  const isRange = /\d+\s*[:.,]\s*\d+\s*[-–]\s*\d+\s*$/.test(refText);
  const lookup = useVerseLookup(refText.replace(/\s*[-–]\s*\d+\s*$/, ""));
  const { saveMut } = useDevotionalMutations({ onSaved: () => setEditor(null) });

  const dayDevo = chosen ?? devo ?? null;
  // Al marcar «usar su versículo», la cita del devocional pasa al campo.
  useEffect(() => {
    if (useDevoVerse && dayDevo?.scripture_ref) setRefText(dayDevo.scripture_ref);
  }, [useDevoVerse, dayDevo?.scripture_ref]);

  // Borradores (y programados sin día visible) que se pueden poner este día.
  const drafts = devos
    .filter((d) => devotionalStatus(d, liveId, today) === "draft")
    .sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))
    .slice(0, 6);

  const repeated =
    lookup.state === "ok"
      ? pastVerses
          .filter(
            (v) =>
              v.scheduled_date !== day &&
              v.slug === lookup.slug &&
              v.chapter === lookup.chapter &&
              v.verse === lookup.verse,
          )
          .map((v) => v.scheduled_date)
      : [];

  const saveDay = useMutation({
    mutationFn: async () => {
      const now = new Date().toISOString();
      // Versículo (solo el primero de un rango: el Inicio muestra uno).
      if (lookup.state === "ok") {
        const { error } = await db.from("scheduled_daily_verses").upsert(
          {
            scheduled_date: day,
            slug: lookup.slug,
            chapter: lookup.chapter,
            verse: lookup.verse,
            updated_at: now,
          },
          { onConflict: "scheduled_date" },
        );
        if (error) throw error;
      } else if (!refText.trim() && verse) {
        const { error } = await db.from("scheduled_daily_verses").delete().eq("id", verse.id);
        if (error) throw error;
      }
      // Frase.
      const p = phraseText.trim();
      if (p && p !== phrase?.phrase) {
        const { error } = await db
          .from("scheduled_daily_inspirations")
          .upsert(
            { scheduled_date: day, phrase: p, updated_at: now },
            { onConflict: "scheduled_date" },
          );
        if (error) throw error;
      } else if (!p && phrase) {
        const { error } = await db
          .from("scheduled_daily_inspirations")
          .delete()
          .eq("id", phrase.id);
        if (error) throw error;
      }
      // Devocional elegido para este día.
      if (chosen) {
        await saveMut.mutateAsync({ ...toDraft(chosen), published_date: day, id: chosen.id });
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["scheduled-daily-verses"] });
      qc.invalidateQueries({ queryKey: ["scheduled-daily-inspirations"] });
      qc.invalidateQueries({ queryKey: ["scheduled-verse-today"] });
      qc.invalidateQueries({ queryKey: ["scheduled-inspiration-today"] });
      onClose();
    },
  });

  const verseBlocked = refText.trim() !== "" && lookup.state !== "ok";

  return (
    <>
      {/* Mientras el editor está abierto la hoja del día se ESCONDE (no se
          desmonta: conserva lo escrito). Abierta debajo, el diálogo modal de
          Radix bloqueaba toques y foco fuera de él: en el editor no se podía
          escribir ni copiar, y tocarlo cerraba la hoja del día. */}
      <Dialog open={!editor} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="gap-0 p-0 sm:max-w-lg overflow-hidden flex flex-col max-h-[90dvh]">
          <div className="px-5 pt-5 pb-3 shrink-0">
            <p className="text-caption uppercase tracking-eyebrow text-primary font-medium">
              Programar
            </p>
            <DialogTitle className="mt-1 text-headline">{longDate(day)}</DialogTitle>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-4 space-y-3">
            {/* Versículo */}
            <Block icon={BookOpen} title="Versículo del día">
              <input
                value={refText}
                onChange={(e) => {
                  setRefText(e.target.value);
                  setUseDevoVerse(false);
                }}
                placeholder="Ejemplo: Juan 3:16"
                aria-label="Cita del versículo del día"
                autoComplete="off"
                className="field-sunken w-full h-11 rounded-xl px-3 text-body text-foreground"
              />
              {lookup.state === "invalid" && (
                <p className="text-caption text-destructive">{lookup.message}</p>
              )}
              {lookup.state === "loading" && (
                <p className="text-caption text-muted-foreground">Buscando {lookup.label}…</p>
              )}
              {lookup.state === "ok" && (
                <>
                  {repeated.length > 0 ? (
                    <p className="text-caption text-warning">
                      Ya salió el {repeated.map((d) => longDate(d).toLowerCase()).join(", ")}.
                      Puedes usarlo igual.
                    </p>
                  ) : (
                    <p className="text-caption text-success">Existe y no se ha usado antes.</p>
                  )}
                  {isRange && (
                    <p className="text-caption text-muted-foreground">
                      El Inicio muestra un solo versículo: se guardará {verseLabel(lookup)}.
                    </p>
                  )}
                  <VersePreview label={verseLabel(lookup)} text={lookup.text} />
                </>
              )}
              {lookup.state === "empty" && (
                <p className="text-caption text-muted-foreground">
                  {verse
                    ? "Vacío: se quitará y saldrá el de la rotación."
                    : "Sin versículo programado sale el de la rotación."}
                </p>
              )}
            </Block>

            {/* Frase */}
            <Block icon={Quote} title="Frase del día">
              <textarea
                value={phraseText}
                onChange={(e) => setPhraseText(e.target.value)}
                rows={2}
                placeholder="Una frase corta para el saludo del Inicio"
                aria-label="Frase del día"
                className="field-sunken w-full rounded-xl px-3 py-2.5 text-body text-foreground resize-none font-serif italic"
              />
              {phraseText.trim() ? (
                <p className="pl-3 border-l-2 border-gold font-serif italic text-callout text-foreground/80">
                  «{phraseText.trim()}»
                </p>
              ) : (
                <p className="text-caption text-muted-foreground">
                  {phrase
                    ? "Vacía: se quitará y saldrá una de la rotación."
                    : "Sin frase programada sale una de la rotación."}
                </p>
              )}
            </Block>

            {/* Devocional */}
            <Block icon={PenLine} title="Devocional">
              {dayDevo ? (
                <div className="flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground">{dayDevo.title}</p>
                    <div className="flex items-center gap-2 mt-1">
                      {chosen ? (
                        <span className="text-caption text-primary">Se programa para este día</span>
                      ) : (
                        <DevotionalBadge
                          d={dayDevo}
                          status={devotionalStatus(dayDevo, liveId, today)}
                          today={today}
                        />
                      )}
                      {dayDevo.scripture_ref && (
                        <span className="text-caption text-muted-foreground truncate">
                          {dayDevo.scripture_ref}
                        </span>
                      )}
                    </div>
                  </div>
                  {chosen ? (
                    <button
                      onClick={() => {
                        setChosen(null);
                        setUseDevoVerse(false);
                      }}
                      className="p-1.5 rounded-lg text-muted-foreground hover:bg-muted"
                      aria-label="Elegir otro"
                    >
                      <X className="size-4" />
                    </button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setEditor({ devo: dayDevo })}
                    >
                      Abrir
                    </Button>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {drafts.length > 0 && (
                    <p className="text-caption text-muted-foreground">Elige un borrador:</p>
                  )}
                  {drafts.map((d) => (
                    <button
                      key={d.id}
                      onClick={() => setChosen(d)}
                      className="raised w-full text-left rounded-xl px-3 py-2"
                    >
                      <span className="block text-sm font-medium text-foreground truncate">
                        {d.title}
                      </span>
                      {d.scripture_ref && (
                        <span className="block text-caption text-muted-foreground truncate">
                          {d.scripture_ref}
                        </span>
                      )}
                    </button>
                  ))}
                  <Button
                    variant="outline"
                    className="w-full"
                    onClick={() => setEditor({ devo: null })}
                  >
                    Escribir uno nuevo
                  </Button>
                </div>
              )}
              {dayDevo?.scripture_ref && (
                <label className="flex items-center gap-2.5 pt-1 text-sm text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useDevoVerse}
                    onChange={(e) => setUseDevoVerse(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  Usar su versículo también como versículo del día
                </label>
              )}
            </Block>
          </div>

          <div className="shrink-0 border-t border-border/60 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2">
            {saveDay.isError && (
              <p className="text-sm text-destructive">No se pudo guardar. Inténtalo de nuevo.</p>
            )}
            <Button
              className="w-full h-11"
              disabled={saveDay.isPending || verseBlocked}
              onClick={() => saveDay.mutate()}
            >
              {saveDay.isPending ? "Guardando…" : "Guardar el día"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {editor && (
        <DevotionalEditorSheet
          key={editor.devo?.id ?? "new"}
          editing={!!editor.devo}
          initial={
            editor.devo ? toDraft(editor.devo) : { ...EMPTY_DEVOTIONAL, published_date: day }
          }
          saving={saveMut.isPending}
          saveError={saveMut.isError}
          occupiedDays={devos
            .filter((d) => d.published_date && d.id !== editor.devo?.id)
            .map((d) => ({ date: d.published_date!, title: d.title, id: d.id }))}
          onClose={() => setEditor(null)}
          onSave={(draft) =>
            editor.devo
              ? saveMut.mutate({ ...draft, id: editor.devo.id })
              : saveMut.mutate(draft, { onSuccess: clearLocalDevotionalDraft })
          }
        />
      )}
    </>
  );
}

function Block({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof BookOpen;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl bg-card ring-1 ring-border p-3.5 space-y-2">
      <h3 className="flex items-center gap-2 text-footnote font-semibold text-foreground">
        <Icon className="size-4 text-primary" strokeWidth={1.8} />
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Cómo se verá en el Inicio (aproximado: el fondo real depende del tema). */
function VersePreview({ label, text }: { label: string; text: string }) {
  return (
    <div className="rounded-2xl p-4 text-white bg-[radial-gradient(120%_90%_at_0%_0%,#6f9ad8_0%,transparent_60%),radial-gradient(120%_120%_at_100%_100%,#2c5a8f_0%,transparent_60%)] bg-[#3f6ea8] shadow-[0_10px_24px_-12px_rgba(30,60,110,0.6)]">
      <p className="text-2xs uppercase tracking-eyebrow font-semibold opacity-85">
        ✦ Versículo del día
      </p>
      <p className="mt-2 font-serif italic text-body leading-relaxed">{quoteScripture(text)}</p>
      <p className="mt-2 text-caption font-semibold opacity-90">{label}</p>
    </div>
  );
}
