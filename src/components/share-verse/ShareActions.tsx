import { ImageIcon, Type } from "lucide-react";

// Los DOS botones de todas las hojas de compartir (versículo, Explorar, nota,
// logro): iguales en tamaño y material para que se reconozcan en cualquier
// sitio. "Compartir imagen" abre el panel nativo, que ya incluye "Guardar
// imagen" (en escritorio, sin panel, descarga el PNG): no hace falta un botón
// de guardar aparte. El texto compartido ya lleva el enlace al pasaje.
// Solo "Compartir imagen" lleva el velo de color: el de texto es neutro para
// que no se confundan (compartir texto por error = WhatsApp solo con el link).
export function ShareActions({
  onText,
  onImage,
  textLabel = "Compartir texto",
  imageLabel = "Compartir imagen",
}: {
  onText: () => void;
  onImage: () => void;
  textLabel?: string;
  imageLabel?: string;
}) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <button type="button" onClick={onText} className="share-action share-action-plain">
        <Type className="size-4" />
        {textLabel}
      </button>
      <button type="button" onClick={onImage} className="share-action">
        <ImageIcon className="size-4" />
        {imageLabel}
      </button>
    </div>
  );
}
