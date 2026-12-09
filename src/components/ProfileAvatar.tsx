import { useState } from "react";
import { useIsoLayoutEffect } from "@/hooks/useIsoLayoutEffect";

// Copia pequeña de la foto de perfil en localStorage (data URL ~10 KB). La foto
// venía de Supabase Storage DESPUÉS de la query del perfil: con red tardaba en
// salir y aparecía de golpe, y sin conexión se veía el icono de imagen rota.
// Con la copia local sale en el primer pintado y también offline; la URL
// remota (con ?t= que cambia en cada subida) decide cuándo hay que renovarla.
//
// Nov. 2026: aun así «siempre se veía cómo aparecía»:
//   · la copia solo se usaba si coincidía con la URL, y la URL llega con la
//     query del perfil (red): hasta entonces salían las iniciales. Ahora, con
//     la URL aún desconocida (`undefined`), se muestra la copia de la cuenta.
//   · la copia entraba con fundido de 300 ms y decodificación asíncrona. Ahora
//     sale tal cual (decoding sync); el fundido queda para la primera descarga.
//   · si la URL cambió, la nueva se descarga por DETRÁS y reemplaza a la copia
//     vieja al estar lista (antes se quitaba la copia y se fundía la remota).
const LS_AVATAR = "manantial.avatar";
const SNAPSHOT_PX = 160; // se muestra a 64 px: suficiente para pantallas 2x–3x

type Stored = { uid: string; url: string; data: string };

function readStored(uid: string): Stored | null {
  try {
    const raw = localStorage.getItem(LS_AVATAR);
    if (!raw) return null;
    const s = JSON.parse(raw) as Stored;
    // Foto de otra cuenta en este dispositivo: fuera (privacidad).
    if (s.uid !== uid) {
      localStorage.removeItem(LS_AVATAR);
      return null;
    }
    return s.data.startsWith("data:image/") ? s : null;
  } catch {
    return null;
  }
}

function snapshot(img: HTMLImageElement, uid: string, url: string): Stored | null {
  try {
    const scale = Math.min(1, SNAPSHOT_PX / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    let data = canvas.toDataURL("image/webp", 0.85);
    // Safari antiguo no codifica WebP (devuelve PNG, mucho más pesado): JPEG.
    if (!data.startsWith("data:image/webp")) {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      data = canvas.toDataURL("image/jpeg", 0.85);
    }
    const s: Stored = { uid, url, data };
    localStorage.setItem(LS_AVATAR, JSON.stringify(s));
    return s;
  } catch {
    /* canvas sin CORS o storage lleno: se queda solo con la remota */
    return null;
  }
}

export function ProfileAvatar({
  uid,
  url,
  fallback,
}: {
  uid: string | undefined;
  /** URL de la foto; `null` = sin foto; `undefined` = aún no se sabe (cargando). */
  url: string | null | undefined;
  fallback: React.ReactNode;
}) {
  const [stored, setStored] = useState<Stored | null>(null);
  const [remoteLoaded, setRemoteLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  // Antes de pintar (SSR y primer render iguales → sin desajuste de hidratación).
  useIsoLayoutEffect(() => {
    setStored(uid ? readStored(uid) : null);
    setRemoteLoaded(false);
    setFailed(false);
  }, [uid, url]);

  // Sin foto (confirmado), o la remota falló sin copia: iniciales.
  if (url === null || (failed && !stored)) return <>{fallback}</>;

  const fresh = !!stored && (url === undefined || stored.url === url);
  // ¿Hay que descargar la remota? Si no hay copia, o la copia es de otra URL.
  const needRemote = !!url && !fresh && !failed;

  if (!stored && !needRemote) {
    // URL aún desconocida y sin copia: círculo neutro (no iniciales que luego
    // «salten» a la foto).
    return <div className="size-full bg-muted" />;
  }

  return (
    <div className="relative size-full bg-muted">
      {stored && (
        <img
          src={stored.data}
          alt="Foto de perfil"
          decoding="sync"
          draggable={false}
          className="absolute inset-0 size-full object-cover"
        />
      )}
      {needRemote && (
        <img
          key={url}
          src={url}
          alt={stored ? "" : "Foto de perfil"}
          aria-hidden={stored ? true : undefined}
          // CORS para poder copiarla a un canvas (Supabase Storage lo permite).
          crossOrigin="anonymous"
          decoding="async"
          draggable={false}
          onLoad={(e) => {
            const s = uid ? snapshot(e.currentTarget, uid, url) : null;
            if (s) setStored(s);
            else setRemoteLoaded(true);
          }}
          onError={() => setFailed(true)}
          className={
            "absolute inset-0 size-full object-cover transition-opacity duration-300 " +
            (remoteLoaded ? "opacity-100" : "opacity-0")
          }
        />
      )}
    </div>
  );
}
