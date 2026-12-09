import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import type { DevotionalDraft } from "@/components/DevotionalEditorSheet";
import { localDayKey } from "@/lib/day";

// Datos y piezas de los devocionales del panel, compartidos por la lista
// (Diario → Devocionales) y el Calendario (Diario → Calendario).

const db = supabase as any;

export type Devotional = {
  id: string;
  title: string;
  content: string;
  scripture_ref: string;
  scripture_text: string | null;
  prayer: string | null;
  author_name: string;
  category?: string;
  published_date: string | null;
  is_published: boolean;
  /** Fuera de Contenido (migración 20261117140000; ausente antes de ella). */
  hidden_in_community?: boolean;
  created_at?: string;
  updated_at?: string;
};

export const EMPTY_DEVOTIONAL: DevotionalDraft = {
  title: "",
  content: "",
  scripture_ref: "",
  scripture_text: "",
  prayer: "",
  author_name: "Manantial",
  published_date: null,
  is_published: false,
};

export type DevotionalStatus = "live" | "scheduled" | "draft" | "archived";

// ── Datos (compartidos con el Calendario) ────────────────────────────────────

export function useDevotionals() {
  return useQuery({
    queryKey: ["admin-devotionals"],
    queryFn: async () => {
      const { data, error } = await db.from("devotionals").select("*");
      if (error) throw error;
      return data as Devotional[];
    },
  });
}

/** El devocional "en vivo" (el que ve la app hoy): espeja la consulta del
 *  Inicio — el publicado con fecha máxima ≤ hoy o, si no hay ninguno con
 *  fecha, el publicado creado más recientemente. */
export function liveDevotionalId(list: Devotional[], today: string): string | null {
  const dated = list.filter((d) => d.is_published && d.published_date && d.published_date <= today);
  if (dated.length > 0)
    return dated.reduce((a, b) => (a.published_date! > b.published_date! ? a : b)).id;
  const published = list.filter((d) => d.is_published && !d.published_date);
  if (published.length === 0) return null;
  return published.reduce((a, b) => ((a.created_at ?? "") > (b.created_at ?? "") ? a : b)).id;
}

export function devotionalStatus(
  d: Devotional,
  liveId: string | null,
  today: string,
): DevotionalStatus {
  if (d.id === liveId) return "live";
  if (d.is_published && d.published_date && d.published_date > today) return "scheduled";
  if (!d.is_published && !(d.published_date && d.published_date <= today)) return "draft";
  return "archived";
}

export function toDraft(d: Devotional): DevotionalDraft {
  return {
    title: d.title,
    content: d.content,
    scripture_ref: d.scripture_ref ?? "",
    scripture_text: d.scripture_text ?? "",
    prayer: d.prayer ?? "",
    author_name: d.author_name,
    published_date: d.published_date,
    is_published: d.is_published,
    // Solo si la columna existe: sin la migración, enviarla rompería el guardado.
    ...(d.hidden_in_community !== undefined && { hidden_in_community: d.hidden_in_community }),
  };
}

export function useDevotionalMutations({
  onSaved,
  onDeleted,
}: {
  onSaved?: (id: string) => void;
  onDeleted?: () => void;
} = {}) {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["admin-devotionals"] });
    qc.invalidateQueries({ queryKey: ["today-devotional"] });
  };

  // Solo puede haber un devocional "en vivo" a la vez: al publicar uno se
  // archivan los demás. Los archivados CONSERVAN su fecha: es el historial
  // que mantiene su post visible en Comunidad (biblioteca) y legible en
  // favoritos — la lectura pública acepta "publicado o ya emitido".
  async function archiveOtherLive(exceptId: string) {
    const today = localDayKey();
    const { error } = await db
      .from("devotionals")
      .update({ is_published: false, updated_at: new Date().toISOString() })
      .neq("id", exceptId)
      .eq("is_published", true)
      .or(`published_date.is.null,published_date.lte.${today}`);
    if (error) throw error;
  }

  const saveMut = useMutation({
    mutationFn: async (draft: DevotionalDraft & { id?: string }): Promise<string> => {
      // Una fecha de hoy o futura implica que el devocional se muestra ese
      // día, así que se publica automáticamente (la lectura pública exige
      // is_published = true). Una fecha pasada NO republica: es el historial
      // de un archivado.
      const today = localDayKey();
      const { id, ...d } = {
        ...draft,
        scripture_ref: draft.scripture_ref.trim(),
        scripture_text: draft.scripture_text?.trim() || null,
        prayer: draft.prayer?.trim() || null,
      };
      const publish = d.is_published || (!!d.published_date && d.published_date >= today);
      let savedId = id;
      if (id) {
        const { error } = await db
          .from("devotionals")
          .update({ ...d, is_published: publish, updated_at: new Date().toISOString() })
          .eq("id", id);
        if (error) throw error;
      } else {
        const { data: inserted, error } = await db
          .from("devotionals")
          .insert({ ...d, is_published: publish })
          .select("id")
          .single();
        if (error) throw error;
        savedId = inserted.id as string;
      }
      const goesLiveNow = publish && (!d.published_date || d.published_date <= today);
      if (goesLiveNow && savedId) await archiveOtherLive(savedId);
      return savedId!;
    },
    onSuccess: (id) => {
      invalidate();
      onSaved?.(id);
    },
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("devotionals").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidate();
      onDeleted?.();
    },
  });

  const toggleMut = useMutation({
    mutationFn: async (d: Devotional) => {
      const today = localDayKey();
      const is_published = !d.is_published;
      // Publicar («Publicar hoy», «Volver a Inicio») = el de HOY: fecha de
      // hoy. Quitar de Inicio: el de hoy (o uno ya emitido) se queda con su
      // fecha y pasa a «Anteriores», SIN salir de Contenido; solo una fecha
      // futura se quita de la agenda (si no quedaría «Programado» fantasma).
      // Antes, quitar el de hoy borraba su fecha: pasaba a borrador y el
      // trigger lo sacaba también de Contenido.
      const published_date = is_published
        ? today
        : d.published_date && d.published_date > today
          ? null
          : (d.published_date ?? today);
      const { error } = await db
        .from("devotionals")
        .update({ is_published, published_date, updated_at: new Date().toISOString() })
        .eq("id", d.id);
      if (error) throw error;
      if (is_published) await archiveOtherLive(d.id);
    },
    onSuccess: invalidate,
  });

  return { saveMut, deleteMut, toggleMut };
}

export function DevotionalBadge({
  d,
  status,
  today,
}: {
  d: Devotional;
  status: DevotionalStatus;
  today: string;
}) {
  if (status === "live") return <Badge variant="live">Hoy en Inicio</Badge>;
  if (status === "scheduled")
    return <Badge variant="scheduled">Sale el {shortDate(d.published_date!, today)}</Badge>;
  if (status === "draft") return <Badge variant="draft">Borrador</Badge>;
  return (
    <Badge variant="muted">{d.published_date ? shortDate(d.published_date, today) : ""}</Badge>
  );
}

// ── Utilidades ───────────────────────────────────────────────────────────────

const DOW = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MON = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** "jue 20 nov" (con el año solo si no es el actual). */
export function shortDate(iso: string, today: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const year = y !== Number(today.slice(0, 4)) ? ` ${y}` : "";
  return `${DOW[date.getDay()]} ${d} ${MON[m - 1]}${year}`;
}
