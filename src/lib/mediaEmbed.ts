export type MediaProvider = "youtube" | "spotify" | "soundcloud" | "applemusic" | "unknown";

/** Cómo dimensionar el iframe del reproductor. */
export type MediaLayout = "video" | "compact" | "tall";

export type MediaEmbed = {
  provider: MediaProvider;
  embedUrl: string | null;
  /**
   * "video" → aspecto 16:9 (YouTube, reproduce completo y gratis).
   * "compact" → una pista/episodio (~152px).
   * "tall" → lista completa: álbum, playlist o programa (~380px), para que se
   * vea la lista de canciones y no solo un reproductor mínimo.
   */
  layout: MediaLayout;
  /**
   * Solo para YouTube: IDs crudos para poder montar un reproductor propio
   * (YouTube IFrame API) con controles de la app en vez del iframe embebido.
   */
  youtube?: { videoId: string | null; listId: string | null };
  /** Problema detectable en el propio enlace (solo YouTube): se avisa al admin
   *  al pegarlo y, si es `invalid`, el reproductor lo dice en vez de cargar. */
  issue?: MediaIssue;
};

export type MediaIssue = {
  /** invalid: probablemente no suene (pero se intenta igual) · warn: sonará
   *  distinto a lo esperado. */
  level: "invalid" | "warn";
  message: string;
};

/**
 * Revisa un enlace de YouTube. Los ids de playlist normales ("PL…") miden 18 o
 * 34 caracteres: uno más corto casi siempre es un enlace cortado al copiarlo
 * (p. ej. "PLbLHc81vRGkM"), y YouTube no lo encuentra — el reproductor se
 * quedaba cargando para siempre.
 */
// Es una HEURÍSTICA, no una regla: el reproductor nunca bloquea por esto (un
// enlace que YouTube sí aceptaba dejó de sonar cuando se bloqueaba). Solo avisa
// en el admin y se muestra como pista si YouTube falla o tarda.
function youtubeIssue(videoId: string | null, listId: string | null): MediaIssue | undefined {
  if (listId) {
    if (/^PL/.test(listId) && listId.length !== 18 && listId.length !== 34) {
      return {
        level: "invalid",
        message: `Puede que el enlace de la playlist esté incompleto (su código tiene ${listId.length} caracteres y los de YouTube suelen tener 18 o 34). Si no suena, vuelve a copiarlo desde YouTube con Compartir → Copiar enlace.`,
      };
    }
    if (/^RD/.test(listId)) {
      return {
        level: "warn",
        message:
          "Es una lista automática (Mix) de YouTube: fuera de YouTube solo suena el primer video, sin lista de pistas. Usa una playlist normal (youtube.com/playlist?list=PL…).",
      };
    }
    return undefined;
  }
  if (videoId) {
    return {
      level: "warn",
      message:
        "Es un video suelto, no una playlist: sonará solo este video (sin lista de pistas). Para una lista, usa el enlace de la playlist (youtube.com/playlist?list=…).",
    };
  }
  return undefined;
}

const UNKNOWN: MediaEmbed = { provider: "unknown", embedUrl: null, layout: "compact" };

function bareHost(url: URL): string {
  return url.hostname.replace(/^www\./, "");
}

/** Devuelve {videoId?, listId?} desde cualquier URL de YouTube / YouTube Music. */
function matchYoutube(url: URL): { videoId: string | null; listId: string | null } | null {
  const host = bareHost(url);
  const youtubeHosts = new Set(["youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"]);
  if (!youtubeHosts.has(host)) return null;

  const listId = url.searchParams.get("list");
  let videoId: string | null = null;

  if (host === "youtu.be") {
    videoId = url.pathname.slice(1) || null;
  } else if (url.pathname === "/watch") {
    videoId = url.searchParams.get("v");
  } else {
    const shorts = url.pathname.match(/^\/shorts\/([^/]+)/);
    const embed = url.pathname.match(/^\/embed\/([^/]+)/);
    if (shorts) videoId = shorts[1];
    else if (embed) videoId = embed[1];
  }

  if (!videoId && !listId) return null;
  return { videoId, listId };
}

function matchSpotify(url: URL): { kind: string; id: string } | null {
  if (bareHost(url) !== "open.spotify.com") return null;
  // Rutas con prefijo de idioma: /intl-es/track/… — se ignora el prefijo.
  const match = url.pathname.match(/\/(track|album|playlist|episode|show|artist)\/([a-zA-Z0-9]+)/);
  if (!match) return null;
  return { kind: match[1], id: match[2] };
}

function matchSoundcloud(url: URL): boolean {
  const host = bareHost(url);
  return host === "soundcloud.com" || host === "on.soundcloud.com";
}

function matchAppleMusic(url: URL): { path: string; isSong: boolean } | null {
  const host = bareHost(url);
  if (host !== "music.apple.com") return null;
  // /{pais}/{album|playlist|song}/…  — una canción suelta usa ?i= o /song/.
  const isSong = /\/song\//.test(url.pathname) || url.searchParams.has("i");
  return { path: url.pathname.replace(/^\//, ""), isSong };
}

export function getMediaEmbed(rawUrl: string | null | undefined): MediaEmbed {
  if (!rawUrl) return UNKNOWN;
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return UNKNOWN;
  }

  const yt = matchYoutube(url);
  if (yt) {
    // Playlist (con o sin video de arranque) → videoseries; video suelto → embed
    // normal. YouTube reproduce completo y gratis, así que es la mejor opción.
    const params = new URLSearchParams({ rel: "0" });
    let embedUrl: string;
    if (yt.videoId) {
      if (yt.listId) params.set("list", yt.listId);
      embedUrl = `https://www.youtube.com/embed/${yt.videoId}?${params}`;
    } else {
      params.set("list", yt.listId!);
      embedUrl = `https://www.youtube.com/embed/videoseries?${params}`;
    }
    return {
      provider: "youtube",
      embedUrl,
      layout: "video",
      youtube: { videoId: yt.videoId, listId: yt.listId },
      issue: youtubeIssue(yt.videoId, yt.listId),
    };
  }

  const sp = matchSpotify(url);
  if (sp) {
    const tall = sp.kind === "album" || sp.kind === "playlist" || sp.kind === "show";
    return {
      provider: "spotify",
      embedUrl: `https://open.spotify.com/embed/${sp.kind}/${sp.id}`,
      layout: tall ? "tall" : "compact",
    };
  }

  const am = matchAppleMusic(url);
  if (am) {
    return {
      provider: "applemusic",
      embedUrl: `https://embed.music.apple.com/${am.path}${url.search}`,
      layout: am.isSong ? "compact" : "tall",
    };
  }

  if (matchSoundcloud(url)) {
    return {
      provider: "soundcloud",
      embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(
        url.toString(),
      )}&auto_play=false&show_comments=false`,
      layout: "tall",
    };
  }

  return UNKNOWN;
}
