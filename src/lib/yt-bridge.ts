import { REMOTE_ORIGIN } from "@/lib/native";

// YouTube en la app de iPhone (dic. 2026). WKWebView no manda Referer desde
// `capacitor://localhost` y YouTube responde con el error 150/152/153. Por eso
// en la app el reproductor NO se crea aquí: se carga la página puente
// `${REMOTE_ORIGIN}/yt-embed` (https, src/lib/yt-embed-page.ts) en un iframe y
// se maneja por postMessage. Este archivo imita la parte de la IFrame API que
// usa GlobalMusicPlayer (`new YT.Player`, `YT.PlayerState`, los métodos de
// control y los getters), así el reproductor no cambia. En la web se usa la
// API de YouTube de siempre.

const BRIDGE_URL = `${REMOTE_ORIGIN}/yt-embed`;
const BRIDGE_ORIGIN = new URL(REMOTE_ORIGIN).origin;

type BridgeState = {
  currentTime: number;
  duration: number;
  playlistIndex: number;
  playlist: string[] | null;
  videoData: { video_id: string; title: string; author: string };
  state: number;
};

type Events = {
  onReady?: (e: { target: BridgedPlayer }) => void;
  onStateChange?: (e: { target: BridgedPlayer; data: number }) => void;
  onError?: (e: { target: BridgedPlayer; data: number }) => void;
};

const PlayerState = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

class BridgedPlayer {
  private iframe: HTMLIFrameElement;
  private events: Events;
  private st: BridgeState | null = null;
  private ready = false;
  private greeted = false;
  private initTimer: number | null = null;
  private onMessage = (e: MessageEvent) => {
    if (e.origin !== BRIDGE_ORIGIN || e.source !== this.iframe.contentWindow) return;
    const d = e.data as { source?: string; type?: string; data?: number; state?: BridgeState };
    if (!d || d.source !== "mn-yt") return;
    if (d.state) this.st = d.state;
    switch (d.type) {
      case "hello":
        this.greeted = true;
        this.stopInit();
        break;
      case "ready":
        this.greeted = true;
        this.stopInit();
        if (!this.ready) {
          this.ready = true;
          this.events.onReady?.({ target: this });
        }
        break;
      case "stateChange":
        this.events.onStateChange?.({ target: this, data: d.data ?? -1 });
        break;
      case "error":
        this.events.onError?.({ target: this, data: d.data ?? 0 });
        break;
    }
  };

  constructor(el: HTMLElement, opts: { events?: Events }) {
    this.events = opts.events ?? {};
    const f = document.createElement("iframe");
    f.src = BRIDGE_URL;
    f.title = "Reproductor de música";
    f.allow = "autoplay; encrypted-media; picture-in-picture";
    f.setAttribute("playsinline", "");
    f.style.cssText = "border:0;width:100%;height:100%;display:block;background:#000";
    el.replaceWith(f);
    this.iframe = f;
    window.addEventListener("message", this.onMessage);
    // La página puente solo responde a quien le habla primero: se le saluda
    // al cargar y, por si el saludo se pierde, cada medio segundo hasta que
    // conteste.
    f.addEventListener("load", () => this.post({ type: "init" }));
    this.initTimer = window.setInterval(() => {
      if (!this.greeted) this.post({ type: "init" });
    }, 500);
  }

  private stopInit() {
    if (this.initTimer !== null) window.clearInterval(this.initTimer);
    this.initTimer = null;
  }

  private post(msg: Record<string, unknown>) {
    try {
      this.iframe.contentWindow?.postMessage({ ...msg, source: "mn-app" }, BRIDGE_ORIGIN);
    } catch {
      /* iframe aún sin cargar */
    }
  }

  private call(method: string, ...args: unknown[]) {
    this.post({ type: "call", method, args });
  }

  // ── Control (se reenvía a la página puente) ──
  cuePlaylist(opts: unknown) {
    this.call("cuePlaylist", opts);
  }
  cueVideoById(id: unknown) {
    this.call("cueVideoById", id);
  }
  loadPlaylist(opts: unknown) {
    this.call("loadPlaylist", opts);
  }
  loadVideoById(id: unknown) {
    this.call("loadVideoById", id);
  }
  playVideoAt(i: number) {
    this.call("playVideoAt", i);
    if (this.st) this.st = { ...this.st, playlistIndex: i };
  }
  playVideo() {
    this.call("playVideo");
  }
  pauseVideo() {
    this.call("pauseVideo");
  }
  stopVideo() {
    this.call("stopVideo");
  }
  seekTo(sec: number, allowSeekAhead?: boolean) {
    this.call("seekTo", sec, allowSeekAhead ?? true);
    if (this.st) this.st = { ...this.st, currentTime: sec };
  }
  nextVideo() {
    this.call("nextVideo");
  }
  previousVideo() {
    this.call("previousVideo");
  }

  // ── Lectura (última foto que mandó la página puente, cada 250 ms) ──
  getCurrentTime() {
    return this.st?.currentTime ?? 0;
  }
  getDuration() {
    return this.st?.duration ?? 0;
  }
  getPlaylistIndex() {
    return this.st?.playlistIndex ?? -1;
  }
  getPlaylist() {
    return this.st?.playlist ?? null;
  }
  getVideoData() {
    return this.st?.videoData ?? { video_id: "", title: "", author: "" };
  }
  getPlayerState() {
    return this.st?.state ?? PlayerState.UNSTARTED;
  }
  getIframe() {
    return this.iframe;
  }

  destroy() {
    this.stopInit();
    window.removeEventListener("message", this.onMessage);
    this.iframe.remove();
  }
}

/** Objeto con la forma de `window.YT` para la app nativa. */
export function bridgedYouTubeApi() {
  return { Player: BridgedPlayer, PlayerState };
}
