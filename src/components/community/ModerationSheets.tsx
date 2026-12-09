import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Ban, Check, Flag, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import { BodyPortal } from "@/components/ui/body-portal";
import { Sheet, SheetClose, SheetGrabber } from "@/components/ui/bottom-sheet";
import { haptic } from "@/lib/haptics";
import { ensureUser } from "@/lib/guest";
import {
  REPORT_REASONS,
  acceptCommunityTerms,
  blockUser,
  refreshAfterModeration,
  reportContent,
  reportErrorMessage,
  type ReportReason,
  type ReportTarget,
} from "@/lib/moderation";

// Hojas de moderación (dic. 2026, App Store 1.2): denunciar con motivo,
// bloquear y aceptar los términos de la comunidad. Van por encima del perfil
// público (z 110) y de la hoja de Contenido.

const Z = "z-[120]";

function ModSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: (dismiss: (after?: () => void) => void) => ReactNode;
}) {
  return (
    <BodyPortal>
      <Sheet
        onClose={onClose}
        label={title}
        zIndex={Z}
        className="verse-sheet sheet-solid glass-surface rounded-t-3xl max-h-[88dvh] shadow-2xl"
      >
        {(dismiss) => (
          <>
            <SheetGrabber />
            <div className="shrink-0 flex items-center justify-between gap-3 px-5 pb-3">
              <h2 className="text-headline font-semibold text-foreground">{title}</h2>
              <SheetClose />
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
              {/* `dismiss(then)` cambia el cierre por `then`: se llama a los dos. */}
              {children((after) =>
                dismiss(() => {
                  onClose();
                  after?.();
                }),
              )}
            </div>
          </>
        )}
      </Sheet>
    </BodyPortal>
  );
}

const ROW =
  "press w-full flex items-center gap-3 px-4 py-3.5 text-left text-body-sm font-medium text-foreground";

/** «⋯» de un comentario ajeno: denunciar o bloquear a su autor. */
export function CommentActionsSheet({
  commentId,
  authorId,
  authorName,
  onProfile,
  onClose,
}: {
  commentId: string;
  authorId: string;
  authorName: string;
  onProfile?: () => void;
  onClose: () => void;
}) {
  const [next, setNext] = useState<"report" | "block" | null>(null);
  if (next === "report")
    return (
      <ReportSheet
        type="comment"
        targetId={commentId}
        authorId={authorId}
        authorName={authorName}
        onClose={onClose}
      />
    );
  if (next === "block") return <BlockSheet userId={authorId} name={authorName} onClose={onClose} />;
  return (
    <ModSheet title="Comentario" onClose={onClose}>
      {(dismiss) => (
        <div className="rounded-2xl ring-1 ring-border bg-card divide-y divide-border/60 overflow-hidden">
          {onProfile && (
            <button type="button" className={ROW} onClick={() => dismiss(onProfile)}>
              <UserRound className="size-[18px] text-muted-foreground" strokeWidth={1.9} />
              Ver el perfil de {authorName}
            </button>
          )}
          <button type="button" className={ROW} onClick={() => setNext("report")}>
            <Flag className="size-[18px] text-destructive" strokeWidth={1.9} />
            Denunciar comentario
          </button>
          <button type="button" className={ROW} onClick={() => setNext("block")}>
            <Ban className="size-[18px] text-destructive" strokeWidth={1.9} />
            Bloquear a {authorName}
          </button>
        </div>
      )}
    </ModSheet>
  );
}

/** Denunciar: motivo + detalle opcional. Lo denunciado deja de verse para
 *  quien lo denunció (lo filtra la base). En comentarios y perfiles se puede
 *  bloquear a la persona en el mismo paso. */
export function ReportSheet({
  type,
  targetId,
  authorId,
  authorName,
  snapshot,
  context,
  onDone,
  onClose,
}: {
  type: ReportTarget;
  targetId: string;
  authorId?: string;
  authorName?: string;
  /** Respuestas de IA: el texto denunciado. */
  snapshot?: string;
  context?: Record<string, unknown>;
  onDone?: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const isAi = type === "ai_answer";
  const reasons = REPORT_REASONS.filter((r) => isAi || !r.ai);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const title =
    type === "comment"
      ? "Denunciar comentario"
      : type === "profile"
        ? "Denunciar perfil"
        : "Reportar respuesta";

  async function send(dismiss: (after?: () => void) => void) {
    if (!reason || busy) return;
    haptic("light");
    setBusy(true);
    try {
      const user = await ensureUser();
      await reportContent({ type, id: targetId, reason, details, snapshot, context });
      if (alsoBlock && authorId) await blockUser(authorId);
      refreshAfterModeration(qc, user.id);
      toast.success(isAi ? "Gracias por avisarnos" : "Denuncia enviada", {
        description: isAi
          ? "Revisaremos esta respuesta."
          : alsoBlock
            ? "La revisaremos en menos de 24 h. Ya no verás a esta persona."
            : "La revisaremos en menos de 24 h. Ya no lo verás.",
      });
      dismiss(onDone);
    } catch (e) {
      toast.error(reportErrorMessage(e));
      setBusy(false);
    }
  }

  return (
    <ModSheet title={title} onClose={onClose}>
      {(dismiss) => (
        <div className="space-y-4">
          <p className="text-footnote text-muted-foreground">
            {isAi
              ? "¿Qué tiene de malo esta respuesta? Nos ayuda a mejorar Explorar."
              : "¿Por qué lo denuncias? Lo revisamos en menos de 24 h y nadie sabrá quién lo denunció."}
          </p>
          <div
            role="radiogroup"
            aria-label="Motivo"
            className="rounded-2xl ring-1 ring-border bg-card divide-y divide-border/60 overflow-hidden"
          >
            {reasons.map((r) => {
              const on = reason === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setReason(r.id)}
                  className="w-full flex items-center gap-3 px-4 py-3 text-left"
                >
                  <span className="flex-1 min-w-0">
                    <span className="block text-body-sm font-medium text-foreground">
                      {r.label}
                    </span>
                    <span className="block text-caption text-muted-foreground">{r.hint}</span>
                  </span>
                  <span
                    className={
                      "size-5 shrink-0 rounded-full grid place-items-center ring-1 transition-colors " +
                      (on ? "bg-primary ring-primary text-primary-foreground" : "ring-border")
                    }
                  >
                    {on && <Check className="size-3" strokeWidth={3} />}
                  </span>
                </button>
              );
            })}
          </div>
          <textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            rows={3}
            maxLength={1000}
            placeholder="Detalles (opcional)"
            className="field-sunken w-full rounded-2xl px-3.5 py-3 text-base text-foreground placeholder:text-muted-foreground outline-none resize-none"
          />
          {authorId && (
            <label className="flex items-center gap-3 px-1 text-body-sm text-foreground">
              <input
                type="checkbox"
                checked={alsoBlock}
                onChange={(e) => setAlsoBlock(e.target.checked)}
                className="size-4 accent-[var(--destructive)]"
              />
              Bloquear también a {authorName || "esta persona"}
            </label>
          )}
          <button
            type="button"
            onClick={() => send(dismiss)}
            disabled={!reason || busy}
            className="btn-tint btn-danger w-full h-12 rounded-xl text-body-sm font-semibold disabled:opacity-50"
          >
            {busy ? "Enviando…" : isAi ? "Enviar reporte" : "Enviar denuncia"}
          </button>
        </div>
      )}
    </ModSheet>
  );
}

/** Confirmar un bloqueo, explicando qué hace. */
export function BlockSheet({
  userId,
  name,
  onDone,
  onClose,
}: {
  userId: string;
  name: string;
  onDone?: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function block(dismiss: (after?: () => void) => void) {
    if (busy) return;
    haptic("light");
    setBusy(true);
    try {
      const user = await ensureUser();
      await blockUser(userId);
      refreshAfterModeration(qc, user.id);
      toast.success(`Bloqueaste a ${name}`, {
        description: "Puedes desbloquear desde tu perfil, en «Personas bloqueadas».",
      });
      dismiss(onDone);
    } catch {
      toast.error("No se pudo bloquear. Revisa tu conexión e inténtalo de nuevo.");
      setBusy(false);
    }
  }
  return (
    <ModSheet title={`Bloquear a ${name}`} onClose={onClose}>
      {(dismiss) => (
        <div className="space-y-4">
          <ul className="space-y-2.5 text-footnote text-muted-foreground">
            <li>· No verás sus comentarios ni sus avisos, y no verá los tuyos.</li>
            <li>· Si eran amigos, dejarán de serlo; no podrá enviarte solicitudes.</li>
            <li>· No le avisamos de que lo bloqueaste.</li>
          </ul>
          <p className="text-caption text-muted-foreground">
            Si además publica algo que infringe las normas, denúncialo para que lo revisemos.
          </p>
          <button
            type="button"
            onClick={() => block(dismiss)}
            disabled={busy}
            className="btn-tint btn-danger w-full h-12 rounded-xl text-body-sm font-semibold disabled:opacity-50"
          >
            {busy ? "Bloqueando…" : "Bloquear"}
          </button>
        </div>
      )}
    </ModSheet>
  );
}

/** Antes del PRIMER comentario: las normas de la comunidad y aceptar los
 *  términos (se guarda la fecha en el perfil). */
export function CommunityTermsSheet({
  onAccepted,
  onClose,
}: {
  onAccepted: () => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  async function accept(dismiss: (after?: () => void) => void) {
    if (busy) return;
    haptic("success");
    setBusy(true);
    try {
      await acceptCommunityTerms();
      dismiss(onAccepted);
    } catch {
      toast.error("No se pudo guardar. Revisa tu conexión e inténtalo de nuevo.");
      setBusy(false);
    }
  }
  return (
    <ModSheet title="Antes de comentar" onClose={onClose}>
      {(dismiss) => (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <span className="size-11 shrink-0 rounded-2xl grid place-items-center bg-success/12 text-success">
              <ShieldCheck className="size-6" strokeWidth={1.8} />
            </span>
            <p className="text-footnote text-muted-foreground leading-snug">
              La comunidad de Manantial es un lugar de respeto. Al comentar te comprometes a:
            </p>
          </div>
          <ul className="space-y-2 text-body-sm text-foreground/85">
            <li>· No insultar, acosar ni amenazar a nadie.</li>
            <li>· No publicar odio, discriminación, contenido sexual o violento.</li>
            <li>· No hacer spam ni compartir datos de otras personas.</li>
          </ul>
          <p className="text-footnote text-muted-foreground leading-snug">
            <strong className="text-foreground/85">Tolerancia cero:</strong> revisamos las denuncias
            en menos de 24 h; el contenido que incumpla las normas se retira y quien lo publicó
            puede ser expulsado. Puedes denunciar y bloquear desde cada comentario y cada perfil.
          </p>
          <p className="text-footnote">
            <Link to="/terminos" className="font-semibold text-primary">
              Leer los Términos de uso
            </Link>
            <span className="text-muted-foreground"> · </span>
            <Link to="/privacidad" className="font-semibold text-primary">
              Privacidad
            </Link>
          </p>
          <button
            type="button"
            onClick={() => accept(dismiss)}
            disabled={busy}
            className="btn-tint w-full h-12 rounded-xl text-body-sm font-semibold disabled:opacity-50"
          >
            {busy ? "Guardando…" : "Acepto los términos"}
          </button>
        </div>
      )}
    </ModSheet>
  );
}
