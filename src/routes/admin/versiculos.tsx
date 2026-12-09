import { Segmented } from "@/components/ui/segmented";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import React, { useState } from "react";
import {
  CalendarDays,
  Trash2,
  BookOpen,
  Clock,
  ChevronDown,
  ChevronUp,
  MessageSquareQuote,
  RotateCcw,
} from "lucide-react";
import { DAILY_VERSES, dailyIndexFor } from "@/data/daily-verses";
import { BOOKS_BY_SLUG } from "@/lib/bible";

const db = supabase as any;

export const Route = createFileRoute("/admin/versiculos")({
  head: () => ({ meta: [{ title: "Versículos · Admin" }] }),
  component: VersiculosPage,
});

type ScheduledVerse = {
  id: string;
  scheduled_date: string;
  slug: string;
  chapter: number;
  verse: number;
  category: string;
};

type ScheduledInspiration = {
  id: string;
  scheduled_date: string;
  phrase: string;
};

async function fetchScheduledVerses(): Promise<ScheduledVerse[]> {
  const { data, error } = await db
    .from("scheduled_daily_verses")
    .select("*")
    .order("scheduled_date", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

async function fetchScheduledInspirations(): Promise<ScheduledInspiration[]> {
  const { data, error } = await db
    .from("scheduled_daily_inspirations")
    .select("*")
    .order("scheduled_date", { ascending: true });
  if (error) throw error;
  return data ?? [];
}

function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString("es-ES", {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function bookName(slug: string): string {
  return BOOKS_BY_SLUG[slug]?.name ?? slug;
}

// ─── PAGE ─────────────────────────────────────────────────────────────────────

function VersiculosPage() {
  const [tab, setTab] = useState<"verses" | "inspirations">("verses");

  const tabs = [
    { id: "verses" as const, label: "Versículos" },
    { id: "inspirations" as const, label: "Frases" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display italic text-2xl text-foreground">Listas</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Lo programado y lo que sale los días libres. Para programar, usa Calendario.
        </p>
      </div>

      <Segmented
        label="Sección"
        value={tab}
        onChange={setTab}
        options={tabs.map((t) => ({ id: t.id, label: t.label }))}
      />

      {tab === "verses" && <VersesTab />}
      {tab === "inspirations" && <InspirationsTab />}
    </div>
  );
}

/* ─── VERSÍCULOS ─────────────────────────────────────────────────────────── */

function VersesTab() {
  const qc = useQueryClient();
  const today = todayISO();

  const { data: scheduled = [], isLoading } = useQuery({
    queryKey: ["scheduled-daily-verses"],
    queryFn: fetchScheduledVerses,
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("scheduled_daily_verses").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["scheduled-daily-verses"] }),
  });

  const past = scheduled.filter((v) => v.scheduled_date < today);
  const upcoming = scheduled.filter((v) => v.scheduled_date >= today);

  return (
    <div className="space-y-6">
      <ScheduledList
        upcoming={upcoming}
        past={past}
        today={today}
        isLoading={isLoading}
        emptyMessage="No hay versículos programados."
        emptyHint="Sale el de la rotación. Prográmalos desde Calendario."
        onDelete={(id) => deleteMutation.mutate(id)}
        deleting={deleteMutation.isPending}
        renderRow={(v, _isToday) => (
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground truncate">
              {bookName(v.slug)} {v.chapter}:{v.verse}
            </p>
            <p className="text-caption text-muted-foreground truncate">
              {formatDate(v.scheduled_date)}
            </p>
          </div>
        )}
        renderBadge={() => null}
      />
      <RotationDisclosure />
    </div>
  );
}

/* ─── INSPIRACIONES ──────────────────────────────────────────────────────── */

function InspirationsTab() {
  const qc = useQueryClient();
  const today = todayISO();

  const { data: scheduled = [], isLoading } = useQuery({
    queryKey: ["scheduled-daily-inspirations"],
    queryFn: fetchScheduledInspirations,
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("scheduled_daily_inspirations").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["scheduled-daily-inspirations"] }),
  });

  const past = scheduled.filter((v) => v.scheduled_date < today);
  const upcoming = scheduled.filter((v) => v.scheduled_date >= today);

  return (
    <div className="space-y-6">
      <ScheduledList
        upcoming={upcoming}
        past={past}
        today={today}
        isLoading={isLoading}
        emptyMessage="No hay frases programadas."
        emptyHint="Sale una de la rotación. Prográmalas desde Calendario."
        onDelete={(id) => deleteMutation.mutate(id)}
        deleting={deleteMutation.isPending}
        renderRow={(v, _isToday) => (
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-foreground line-clamp-2 leading-snug">
              {v.phrase}
            </p>
            <p className="text-caption text-muted-foreground mt-0.5">
              {formatDate(v.scheduled_date)}
            </p>
          </div>
        )}
        renderBadge={() => (
          <MessageSquareQuote
            className="size-3.5 text-muted-foreground/40 shrink-0"
            strokeWidth={1.5}
          />
        )}
      />
    </div>
  );
}

/* ─── ROTACIÓN AUTOMÁTICA ────────────────────────────────────────────────── */

/** La rotación es solo consulta: plegada bajo los programados (antes ocupaba
 *  una pestaña entera). */
function RotationDisclosure() {
  const [open, setOpen] = useState(false);
  return (
    <section className="border-t border-border/60 pt-5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 text-left"
      >
        <RotateCcw className="size-4 text-primary/70 shrink-0" strokeWidth={1.6} />
        <span className="flex-1 text-sm font-semibold text-foreground">
          Qué sale los días sin programar
        </span>
        {open ? (
          <ChevronUp className="size-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="size-4 text-muted-foreground" />
        )}
      </button>
      {open && (
        <div className="mt-4">
          <RotationTab />
        </div>
      )}
    </section>
  );
}

function RotationTab() {
  const today = todayISO();
  const [days, setDays] = useState(30);

  // Build upcoming rotation calendar (next N days)
  const rows: Array<{ iso: string; entry: (typeof DAILY_VERSES)[0]; index: number }> = [];
  const [y0, m0, d0] = today.split("-").map(Number);
  for (let i = 0; i < days; i++) {
    const date = new Date(y0, m0 - 1, d0 + i);
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const idx = dailyIndexFor(date);
    rows.push({ iso, entry: DAILY_VERSES[idx], index: idx });
  }

  return (
    <div className="space-y-5">
      <p className="text-xs text-muted-foreground">
        {DAILY_VERSES.length} versículos elegidos a mano rotan los días sin uno programado.
      </p>

      {/* Próximos N días */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Próximos {days} días (si no hay programado)
          </p>
          <div className="flex gap-1">
            {[14, 30, 60].map((n) => (
              <button
                key={n}
                onClick={() => setDays(n)}
                className={
                  "text-2xs px-2.5 py-1 rounded-lg ring-1 transition " +
                  (days === n
                    ? "ring-primary bg-primary/10 text-primary"
                    : "ring-border text-muted-foreground hover:ring-primary/40")
                }
              >
                {n}d
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-border/40 rounded-2xl ring-1 ring-border/60 bg-card overflow-hidden">
          {rows.map(({ iso, entry, index }) => {
            const isToday = iso === today;
            return (
              <div
                key={iso}
                className={
                  "flex items-center gap-3 px-4 py-2.5 text-sm " + (isToday ? "bg-primary/5" : "")
                }
              >
                <div className="min-w-[80px] shrink-0">
                  <span
                    className={
                      "text-2xs font-semibold " +
                      (isToday ? "text-primary" : "text-muted-foreground/70")
                    }
                  >
                    {isToday ? "HOY" : formatDate(iso).slice(0, -6)}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <span className="font-medium text-foreground">
                    {bookName(entry.slug)} {entry.chapter}:{entry.verse}
                  </span>
                </div>
                <span className="text-micro text-muted-foreground/40 shrink-0 tabular-nums">
                  #{index + 1}/{DAILY_VERSES.length}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Lista completa de los 134 versículos */}
      <FullRotationList />
    </div>
  );
}

function FullRotationList() {
  const [open, setOpen] = useState(false);

  return (
    <section>
      <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-2 group">
        <BookOpen className="size-4 text-muted-foreground/50" strokeWidth={1.6} />
        <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground/60 group-hover:text-muted-foreground transition">
          Todos los de la rotación ({DAILY_VERSES.length})
        </span>
        {open ? (
          <ChevronUp className="size-3.5 text-muted-foreground/40" />
        ) : (
          <ChevronDown className="size-3.5 text-muted-foreground/40" />
        )}
      </button>

      {open && (
        <div className="mt-3 divide-y divide-border/40 rounded-2xl ring-1 ring-border/60 bg-card overflow-hidden">
          {DAILY_VERSES.map((entry, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="text-2xs text-muted-foreground/40 min-w-[28px] tabular-nums">
                #{i + 1}
              </span>
              <div className="flex-1 min-w-0">
                <span className="font-medium text-foreground">
                  {bookName(entry.slug)} {entry.chapter}:{entry.verse}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/* ─── SHARED ─────────────────────────────────────────────────────────────── */

function ScheduledList<T extends { id: string; scheduled_date: string }>({
  upcoming,
  past,
  today,
  isLoading,
  emptyMessage,
  emptyHint,
  onDelete,
  deleting,
  renderRow,
  renderBadge,
}: {
  upcoming: T[];
  past: T[];
  today: string;
  isLoading: boolean;
  emptyMessage: string;
  emptyHint: string;
  onDelete: (id: string) => void;
  deleting: boolean;
  renderRow: (item: T, isToday: boolean) => React.ReactNode;
  renderBadge: (item: T) => React.ReactNode;
}) {
  return (
    <>
      <section>
        <div className="flex items-center gap-2 mb-3">
          <CalendarDays className="size-4 text-primary/70" strokeWidth={1.6} />
          <h3 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Próximos ({upcoming.length})
          </h3>
        </div>
        {isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-muted/50 animate-pulse" />
            ))}
          </div>
        ) : upcoming.length === 0 ? (
          <div className="py-10 text-center rounded-2xl ring-1 ring-border/60 bg-card">
            <BookOpen className="size-8 text-muted-foreground/40 mx-auto mb-2" strokeWidth={1.3} />
            <p className="text-sm text-muted-foreground">{emptyMessage}</p>
            <p className="text-xs text-muted-foreground/60 mt-1">{emptyHint}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {upcoming.map((v) => (
              <ScheduledRow
                key={v.id}
                item={v}
                isToday={v.scheduled_date === today}
                onDelete={() => onDelete(v.id)}
                deleting={deleting}
                renderRow={renderRow}
                renderBadge={renderBadge}
              />
            ))}
          </div>
        )}
      </section>

      {past.length > 0 && (
        <PastSection
          past={past}
          today={today}
          onDelete={onDelete}
          deleting={deleting}
          renderRow={renderRow}
          renderBadge={renderBadge}
        />
      )}
    </>
  );
}

function ScheduledRow<T extends { id: string; scheduled_date: string }>({
  item,
  isToday,
  onDelete,
  deleting,
  renderRow,
  renderBadge,
}: {
  item: T;
  isToday: boolean;
  onDelete: () => void;
  deleting: boolean;
  renderRow: (item: T, isToday: boolean) => React.ReactNode;
  renderBadge: (item: T) => React.ReactNode;
}) {
  return (
    <div
      className={
        "flex items-center gap-3 px-4 py-3 rounded-xl ring-1 transition " +
        (isToday ? "ring-primary/40 bg-primary/5" : "ring-border/60 bg-card")
      }
    >
      <div className="flex flex-col items-center min-w-[52px]">
        <span
          className={
            "text-2xs uppercase tracking-widest font-semibold " +
            (isToday ? "text-primary" : "text-muted-foreground/60")
          }
        >
          {isToday ? "HOY" : item.scheduled_date.slice(5).replace("-", "/")}
        </span>
        {!isToday && (
          <span className="text-micro text-muted-foreground/40">
            {item.scheduled_date.slice(0, 4)}
          </span>
        )}
      </div>
      {renderRow(item, isToday)}
      {renderBadge(item)}
      <button
        onClick={onDelete}
        disabled={deleting}
        className="p-1.5 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition"
        aria-label="Eliminar"
      >
        <Trash2 className="size-3.5" strokeWidth={1.7} />
      </button>
    </div>
  );
}

function PastSection<T extends { id: string; scheduled_date: string }>({
  past,
  today,
  onDelete,
  deleting,
  renderRow,
  renderBadge,
}: {
  past: T[];
  today: string;
  onDelete: (id: string) => void;
  deleting: boolean;
  renderRow: (item: T, isToday: boolean) => React.ReactNode;
  renderBadge: (item: T) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section>
      <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-2 mb-3 group">
        <Clock className="size-4 text-muted-foreground/50" strokeWidth={1.6} />
        <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground/60 group-hover:text-muted-foreground transition">
          Anteriores ({past.length})
        </span>
        {open ? (
          <ChevronUp className="size-3.5 text-muted-foreground/40" />
        ) : (
          <ChevronDown className="size-3.5 text-muted-foreground/40" />
        )}
      </button>
      {open && (
        <div className="space-y-2 opacity-60">
          {past
            .slice()
            .reverse()
            .map((v) => (
              <ScheduledRow
                key={v.id}
                item={v}
                isToday={false}
                onDelete={() => onDelete(v.id)}
                deleting={deleting}
                renderRow={renderRow}
                renderBadge={renderBadge}
              />
            ))}
        </div>
      )}
    </section>
  );
}
