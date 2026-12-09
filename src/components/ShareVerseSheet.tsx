import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Layers, Palette, Type, X, ImageIcon, RefreshCw } from "lucide-react";
import { loadCustomFonts, registerAllCustomFonts, type CustomFont } from "@/lib/custom-fonts";
import { toast } from "sonner";
import { SegIndicator } from "@/components/ui/segmented";
import {
  type Tab,
  type Cfg,
  DEFAULT_CFG,
  STORAGE_KEY,
  drawCanvas,
} from "@/components/share-verse/canvas";
import { FondoTab, TextoTab, DisenoTab, FormatoTab } from "@/components/share-verse/tabs";
import { ShareActions } from "@/components/share-verse/ShareActions";
import { buildShareText, buildShareUrl, type SharedVerse } from "@/lib/share-verse";

// GRAD_PRESETS se importa desde aquí en otras tarjetas (estudio, notas).
export { GRAD_PRESETS } from "@/components/share-verse/canvas";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Versículos en orden, cada uno con su número (el texto se arma aquí). */
  verses: SharedVerse[];
  reference: string;
  version?: string;
  /** Pasaje en el lector: con él se añade el enlace "Léelo en Manantial". */
  book?: string;
  chapter?: number;
};

export function ShareVerseSheet({
  open,
  onClose,
  verses,
  reference,
  version,
  book,
  chapter,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // bgImage is kept outside cfg (too large for localStorage)
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const [bgImageName, setBgImageName] = useState("");

  const [cfg, setCfg] = useState<Cfg>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return { ...DEFAULT_CFG, ...JSON.parse(raw) };
    } catch {}
    return DEFAULT_CFG;
  });

  const [tab, setTab] = useState<Tab>("fondo");
  const [customFonts, setCustomFonts] = useState<CustomFont[]>(() => loadCustomFonts());

  const refreshCustomFonts = useCallback(() => setCustomFonts(loadCustomFonts()), []);

  const update = useCallback((patch: Partial<Cfg>) => {
    setCfg((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    // Ensure all custom fonts are registered before drawing
    registerAllCustomFonts().then(() =>
      document.fonts.ready.then(() => {
        drawCanvas(canvasRef.current, verses, reference, cfg, bgImage, version);
      }),
    );
  }, [open, verses, reference, cfg, bgImage, version]);

  // Pantalla completa: el lector de detrás no debe desplazarse. Antes era una
  // hoja inferior y el `preventDefault` de onTouchMove no hacía nada (React
  // registra touchmove como pasivo): al arrastrar sobre la vista previa o al
  // llegar al final de la lista, se desplazaba el lector en vez de la hoja.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const url = useMemo(
    () =>
      book && chapter
        ? buildShareUrl({ book, chapter, verses: verses.map((v) => v.v), version })
        : undefined,
    [book, chapter, verses, version],
  );

  if (!open) return null;

  const filename = `${reference.replace(/\s+/g, "-").toLowerCase()}.png`;

  const directDownload = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const shareAPI = (blob: Blob) => {
    const file = new File([blob], filename, { type: "image/png" });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      // Pie de la imagen (WhatsApp lo usa de texto): referencia + enlace, no el
      // versículo entero, que ya va dibujado.
      const caption = url ? `${reference} — Léelo en Manantial: ${url}` : reference;
      nav.share({ files: [file], title: reference, text: caption }).catch(() => {});
    } else {
      directDownload(blob);
    }
  };

  // Compartir — siempre abre el panel nativo del SO (AirDrop, WhatsApp, etc.)
  const doShare = async () => {
    const c = canvasRef.current;
    if (!c) return;
    c.toBlob(async (blob) => {
      if (!blob) return;
      shareAPI(blob);
    });
  };

  // Compartir SOLO el texto (básico), alternativa ligera a la imagen: abre el
  // panel nativo con texto plano (WhatsApp, Notas, correo…). Sin panel nativo
  // (escritorio), copia el versículo al portapapeles. El enlace va DENTRO del
  // texto (no en `url`): varias apps descartan el texto si reciben también url.
  const doShareText = () => {
    const body = buildShareText({ verses, reference, version, url });
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share) {
      nav.share({ title: reference, text: body }).catch(() => {});
    } else {
      navigator.clipboard
        ?.writeText(body)
        .then(() => toast.success("Versículo copiado"))
        .catch(() => {});
    }
  };

  const reset = () => {
    setCfg(DEFAULT_CFG);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {}
  };

  const [arW, arH] = cfg.aspect.split(":").map(Number);

  const TABS: Array<[Tab, React.ReactNode, string]> = [
    ["fondo", <ImageIcon className="size-4" />, "Fondo"],
    ["texto", <Type className="size-4" />, "Texto"],
    ["diseno", <Palette className="size-4" />, "Diseño"],
    ["formato", <Layers className="size-4" />, "Formato"],
  ];

  // Pantalla completa (no hoja): editar la imagen es una tarea en sí, con más
  // sitio para la vista previa y sin nada detrás que se pueda desplazar. Solo
  // la lista de opciones se desplaza (`overscroll-contain`); cabecera, vista
  // previa, pestañas y botones van con `touch-none` para que un arrastre sobre
  // ellos no mueva nada.
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={verses.length > 1 ? "Compartir pasaje" : "Compartir versículo"}
      className="fixed inset-0 z-[100] bg-background flex flex-col overscroll-none"
      style={{ paddingTop: "env(safe-area-inset-top)" }}
    >
      <div className="w-full max-w-[520px] mx-auto flex-1 min-h-0 flex flex-col">
        {/* ── Cabecera ────────────────────────────────────────────────────── */}
        <div className="touch-none grid grid-cols-[40px_1fr_40px] items-center px-3 h-14 shrink-0">
          <button
            onClick={onClose}
            aria-label="Cerrar"
            className="size-10 grid place-items-center rounded-full hover:bg-muted active:opacity-60"
          >
            <X className="size-5" />
          </button>
          <h3 className="text-center font-semibold text-foreground text-body truncate">
            {verses.length > 1 ? "Compartir pasaje" : "Compartir versículo"}
          </h3>
          <button
            onClick={reset}
            title="Restablecer"
            aria-label="Restablecer diseño"
            className="size-10 grid place-items-center rounded-full hover:bg-muted text-muted-foreground active:opacity-60"
          >
            <RefreshCw className="size-4" />
          </button>
        </div>

        {/* ── Vista previa ────────────────────────────────────────────────── */}
        <div className="touch-none px-5 pt-1 pb-4 shrink-0 flex justify-center">
          <div
            className="rounded-2xl overflow-hidden ring-1 ring-border shadow-[0_12px_32px_-14px_rgb(0_0_0/0.45)]"
            style={{ height: "min(38dvh, 340px)", aspectRatio: `${arW} / ${arH}`, flexShrink: 0 }}
          >
            <canvas ref={canvasRef} className="w-full h-full block" />
          </div>
        </div>

        {/* ── Pestañas ────────────────────────────────────────────────────── */}
        <div className="touch-none px-5 shrink-0">
          <div className="seg-track flex gap-0.5 p-1 rounded-2xl" role="tablist">
            <SegIndicator index={TABS.findIndex(([id]) => id === tab)} count={TABS.length} />
            {TABS.map(([id, icon, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`flex-1 h-10 rounded-lg text-label font-medium flex items-center justify-center gap-1.5 transition ${
                  tab === id ? "seg-btn is-on" : "seg-btn"
                }`}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* ── Opciones (lo único que se desplaza) ──────────────────────────── */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 min-h-0">
          {tab === "fondo" && (
            <FondoTab
              cfg={cfg}
              update={update}
              bgImageName={bgImageName}
              onBgImageChange={(img, name) => {
                setBgImage(img);
                setBgImageName(name);
                update({ bgMode: "image" });
              }}
            />
          )}
          {tab === "texto" && (
            <TextoTab
              cfg={cfg}
              update={update}
              customFonts={customFonts}
              onFontUploaded={refreshCustomFonts}
              multiVerse={verses.length > 1}
            />
          )}
          {tab === "diseno" && <DisenoTab cfg={cfg} update={update} />}
          {tab === "formato" && <FormatoTab cfg={cfg} update={update} />}
        </div>

        {/* ── Acciones: dos botones gemelos (ver ShareActions) ─────────────── */}
        <div
          className="touch-none px-5 pt-3 shrink-0 border-t border-border/60"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom), 1rem)" }}
        >
          <ShareActions onText={doShareText} onImage={doShare} />
        </div>
      </div>
    </div>
  );
}

// ─── Tab: Fondo ───────────────────────────────────────────────────────────────
