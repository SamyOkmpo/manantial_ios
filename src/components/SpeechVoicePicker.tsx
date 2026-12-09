import { useState } from "react";
import { Check, ChevronLeft, Minus, Plus, Play, Sparkles } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { voiceQuality, type VoiceQuality } from "@/hooks/useChapterSpeech";
import { cleanName, qualityBadge, regionName, uriVariant } from "@/lib/speech-voices";

const IS_IOS =
  typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
const IS_ANDROID = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

const BADGE_CLS: Record<VoiceQuality, string> = {
  premium: "bg-primary/15 text-primary",
  enhanced: "bg-success/15 text-success",
  standard: "bg-foreground/[0.07] text-muted-foreground",
  online: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  basic: "ring-1 ring-inset ring-foreground/15 text-muted-foreground",
};

type Props = {
  voices: SpeechSynthesisVoice[];
  voiceURI: string | null;
  activeVoice?: SpeechSynthesisVoice | null;
  hiddenVoiceURIs: Set<string>;
  previewURI: string | null;
  onVoiceChange: (uri: string | null) => void;
  onVoiceHiddenChange: (uri: string, hidden: boolean) => void;
  onPreview: (voice: SpeechSynthesisVoice) => void;
  onStopPreview: () => void;
  onBack: () => void;
};

/**
 * Vista «Voz» dentro de la hoja de Escuchar (se empuja desde la derecha, como
 * en Ajustes de iOS). Sustituye al <select> nativo, que no dejaba oír una voz
 * antes de elegirla. Aquí vive el ÚNICO tutorial para conseguir voces mejores;
 * «¿No se oye?» solo habla de volumen y silencio.
 */
export function SpeechVoicePicker({
  voices,
  voiceURI,
  activeVoice,
  hiddenVoiceURIs,
  previewURI,
  onVoiceChange,
  onVoiceHiddenChange,
  onPreview,
  onStopPreview,
  onBack,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [allVoices, setAllVoices] = useState<SpeechSynthesisVoice[] | null>(null);

  const visible = voices.filter((v) => !hiddenVoiceURIs.has(v.voiceURI));
  const hidden = voices.filter((v) => hiddenVoiceURIs.has(v.voiceURI));
  const natural = visible.filter((v) => {
    const q = voiceQuality(v);
    return q === "premium" || q === "enhanced";
  });
  const standard = visible.filter((v) => !natural.includes(v));
  // «Automática» = la mejor visible (la lista ya viene ordenada de mejor a peor).
  const autoVoice = visible[0] ?? null;
  const selectedURI = voiceURI && activeVoice ? activeVoice.voiceURI : null;

  const choose = (uri: string | null) => {
    haptic("light");
    onStopPreview();
    onVoiceChange(uri);
  };
  const hide = (v: SpeechSynthesisVoice) => {
    haptic("light");
    if (v.voiceURI === selectedURI) onVoiceChange(null);
    onVoiceHiddenChange(v.voiceURI, true);
  };
  const loadAllVoices = () => {
    const list = [...window.speechSynthesis.getVoices()].sort(
      (x, y) =>
        Number(!x.lang.startsWith("es")) - Number(!y.lang.startsWith("es")) ||
        x.lang.localeCompare(y.lang) ||
        x.name.localeCompare(y.name),
    );
    setAllVoices(list);
  };

  const previewButton = (v: SpeechSynthesisVoice, label: string) => {
    const playing = previewURI === v.voiceURI;
    return (
      <button
        onClick={(e) => {
          e.stopPropagation();
          haptic("light");
          if (playing) onStopPreview();
          else onPreview(v);
        }}
        aria-label={playing ? "Detener prueba" : `Probar ${label}`}
        className={
          "shrink-0 inline-flex items-center justify-center size-9 rounded-full transition-[transform,background-color,color] duration-200 active:scale-90 " +
          (playing
            ? "bg-primary/20 text-primary ring-1 ring-primary/45"
            : "bg-primary/[0.12] text-primary")
        }
      >
        {playing ? (
          <span className="inline-flex items-end gap-[2px] h-3" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="w-[2.5px] h-full rounded-full bg-current origin-bottom"
                style={{ animation: `speech-eq 800ms ease-in-out ${-i * 260}ms infinite` }}
              />
            ))}
          </span>
        ) : (
          <Play className="size-3.5 ml-0.5" fill="currentColor" strokeWidth={0} />
        )}
      </button>
    );
  };

  const row = (v: SpeechSynthesisVoice, isHidden = false) => {
    const name = cleanName(v);
    const region = regionName(v.lang);
    const badge = qualityBadge(v);
    const selected = !isHidden && v.voiceURI === selectedURI;
    return (
      <div
        role="button"
        tabIndex={0}
        aria-pressed={selected}
        onClick={() => !isHidden && !editing && choose(v.voiceURI)}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && !isHidden && !editing) {
            e.preventDefault();
            choose(v.voiceURI);
          }
        }}
        className={
          "flex items-center gap-2 min-h-14 pl-3 pr-2.5 py-1.5 cursor-pointer active:bg-foreground/[0.05] " +
          (isHidden ? "opacity-60" : "")
        }
      >
        <span className="w-7 shrink-0 inline-flex items-center justify-center">
          {isHidden ? (
            <button
              onClick={(e) => {
                e.stopPropagation();
                haptic("light");
                onVoiceHiddenChange(v.voiceURI, false);
              }}
              aria-label={`Mostrar ${name}`}
              className="inline-flex items-center justify-center size-[22px] rounded-full bg-success text-white"
            >
              <Plus className="size-3.5" strokeWidth={3} />
            </button>
          ) : editing ? (
            <button
              onClick={(e) => {
                e.stopPropagation();
                hide(v);
              }}
              aria-label={`Ocultar ${name}`}
              className="inline-flex items-center justify-center size-[22px] rounded-full bg-red-500 text-white"
            >
              <Minus className="size-3.5" strokeWidth={3} />
            </button>
          ) : selected ? (
            <Check className="size-[18px] text-primary" strokeWidth={2.8} />
          ) : null}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-body leading-tight truncate">{name}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-footnote text-muted-foreground">
            {region && <span className="truncate">{region}</span>}
            <span
              className={
                "shrink-0 px-[7px] rounded-full text-caption font-bold tracking-[0.03em] leading-[1.5] " +
                BADGE_CLS[badge.q]
              }
            >
              {badge.text}
            </span>
          </span>
        </span>
        {!editing && previewButton(v, name)}
      </div>
    );
  };

  const sep = <div className="ml-12 h-px bg-foreground/[0.08]" aria-hidden="true" />;
  const group = (title: string, items: SpeechSynthesisVoice[]) =>
    items.length === 0 ? null : (
      <>
        <div className="mt-5 mb-1.5 px-1 text-label font-semibold uppercase tracking-[0.04em] text-muted-foreground">
          {title}
        </div>
        <div className="rounded-xl bg-foreground/[0.05] overflow-hidden">
          {items.map((v, i) => (
            <div key={v.voiceURI}>
              {i > 0 && sep}
              {row(v)}
            </div>
          ))}
        </div>
      </>
    );

  const tip = (
    <div className="mt-5 flex gap-2.5 rounded-xl bg-primary/[0.08] px-3.5 py-3 text-footnote leading-snug">
      <Sparkles className="size-[18px] shrink-0 text-primary mt-px" strokeWidth={2} />
      <div>
        <strong className="font-semibold">¿Quieres una voz más natural?</strong>{" "}
        {IS_IOS ? (
          <>
            Las voces Mejorada y Superior se descargan gratis y funcionan sin internet.
            <span className="block mt-1 text-muted-foreground">
              Ajustes → Accesibilidad → Contenido leído → Voces → Español
            </span>
          </>
        ) : IS_ANDROID ? (
          <>
            Instala los datos de voz en español y vuelve a abrir la app.
            <span className="block mt-1 text-muted-foreground">
              Samsung: Ajustes → Administración general → Idioma → Texto a voz. Otros: Ajustes →
              Sistema → Idiomas → Salida de texto a voz → Servicios de voz de Google → engranaje →
              Instalar datos de voz → Español.
            </span>
          </>
        ) : (
          <>
            En los ajustes de voz del sistema (Texto a voz) puedes instalar voces en español de
            mejor calidad. Las que dicen «Con internet» no suenan sin conexión.
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="animate-in fade-in slide-in-from-right-8 duration-300">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center -mx-1 pb-1">
        <button
          onClick={() => {
            onStopPreview();
            onBack();
          }}
          className="justify-self-start inline-flex items-center gap-0.5 py-1.5 pr-2 text-body text-primary active:opacity-60"
        >
          <ChevronLeft className="size-5" strokeWidth={2.4} />
          Escuchar
        </button>
        <span className="text-headline font-semibold">Voz</span>
        {voices.length > 0 ? (
          <button
            onClick={() => {
              haptic("light");
              onStopPreview();
              setEditing((e) => !e);
            }}
            className={
              "justify-self-end py-1.5 px-2 text-body text-primary active:opacity-60 " +
              (editing ? "font-semibold" : "")
            }
          >
            {editing ? "OK" : "Editar"}
          </button>
        ) : (
          <span />
        )}
      </div>

      <div className="max-h-[62dvh] overflow-y-auto overscroll-contain -mx-5 px-5 pb-1">
        {voices.length === 0 ? (
          <p className="mt-4 text-body-sm text-muted-foreground">
            El sistema aún no ha entregado voces. Cierra la app del todo, vuelve a abrirla y entra
            otra vez aquí.
          </p>
        ) : (
          <>
            <div className="mt-2 rounded-xl bg-foreground/[0.05] overflow-hidden">
              <div
                role="button"
                tabIndex={0}
                aria-pressed={!selectedURI}
                onClick={() => !editing && choose(null)}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === " ") && !editing) {
                    e.preventDefault();
                    choose(null);
                  }
                }}
                className="flex items-center gap-2 min-h-14 pl-3 pr-2.5 py-1.5 cursor-pointer active:bg-foreground/[0.05]"
              >
                <span className="w-7 shrink-0 inline-flex items-center justify-center">
                  {!selectedURI && <Check className="size-[18px] text-primary" strokeWidth={2.8} />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-body leading-tight">Automática</span>
                  <span className="mt-0.5 block text-footnote text-muted-foreground truncate">
                    Usa la mejor instalada
                    {autoVoice ? `: ${cleanName(autoVoice)} · ${regionName(autoVoice.lang)}` : ""}
                  </span>
                </span>
                {autoVoice && !editing && previewButton(autoVoice, "la automática")}
              </div>
            </div>

            {group("Más naturales", natural)}
            {group(natural.length ? "Estándar" : "Voces", standard)}
            {natural.length === 0 && tip}
            <p className="mt-2 px-1 text-footnote leading-snug text-muted-foreground">
              {editing
                ? "Oculta las voces que no quieras ver. Siguen en «Ocultas»."
                : "Toca una voz para elegirla, o su botón para oírla antes."}
            </p>

            {hidden.length > 0 && (
              <>
                <div className="mt-5 mb-1.5 px-1 flex items-center justify-between text-label font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                  <span>Ocultas · {hidden.length}</span>
                  <button
                    onClick={() => setShowHidden((s) => !s)}
                    className="normal-case tracking-normal font-medium text-primary"
                  >
                    {showHidden ? "Ocultar lista" : "Ver"}
                  </button>
                </div>
                {showHidden && (
                  <div className="rounded-xl bg-foreground/[0.05] overflow-hidden">
                    {hidden.map((v, i) => (
                      <div key={v.voiceURI}>
                        {i > 0 && sep}
                        {row(v, true)}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {natural.length > 0 && tip}
          </>
        )}

        {/* Diagnóstico: TODAS las voces que el sistema entrega a la web (sin
            filtrar por idioma). Sirve para ver si una voz descargada llega a
            la PWA. */}
        <div className="mt-4 mb-2 px-1 text-label text-muted-foreground">
          <button
            onClick={() => (allVoices ? setAllVoices(null) : loadAllVoices())}
            className="font-medium underline underline-offset-2"
          >
            {allVoices ? "Ocultar voces del dispositivo" : "Ver todas las voces del dispositivo"}
          </button>
          {allVoices && (
            <div className="mt-2 space-y-1.5">
              <p className="text-caption">
                {allVoices.length === 0
                  ? "El sistema aún no ha entregado voces. Cierra la app del todo, vuelve a abrirla y toca otra vez."
                  : `El sistema entrega ${allVoices.length} voces a la app (${allVoices.filter((v) => v.lang.startsWith("es")).length} en español). Si una voz que descargaste no aparece aquí, el sistema no la ofrece a las webs y no se puede usar desde la app.`}
              </p>
              <ul className="space-y-0.5 text-caption">
                {allVoices.map((v, i) => (
                  <li
                    key={`${v.voiceURI}-${i}`}
                    className={
                      v.lang.startsWith("es") ? "font-semibold text-foreground" : "opacity-60"
                    }
                  >
                    {v.name} · {v.lang}
                    {uriVariant(v) ? ` · ${uriVariant(v).toLowerCase()}` : ""}
                    <span className="block font-normal opacity-60 break-all">{v.voiceURI}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
