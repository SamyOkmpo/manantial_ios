// Página PUENTE de YouTube para la app de iPhone (dic. 2026), servida por la
// web en `/yt-embed` (src/server.ts).
//
// Por qué: la app vive en `capacitor://localhost` y WKWebView NO envía la
// cabecera Referer desde un esquema propio. Desde 2025 YouTube la exige para
// los reproductores insertados y, sin ella, da el error 150/152/153 («Error
// de configuración del reproductor»). Esta página vive en https (nuestro
// dominio), así que el reproductor de YouTube que crea dentro SÍ recibe un
// Referer válido. La app la mete en un iframe y la maneja por postMessage
// (src/lib/yt-bridge.ts), con los mismos métodos que la IFrame API.
//
// Seguridad: solo obedece a mensajes de la app nativa (capacitor://localhost,
// ionic://localhost) y solo a los métodos de la lista; no lee nada del
// usuario ni guarda nada.

export const YT_EMBED_HTML = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="robots" content="noindex">
<title>Manantial · reproductor</title>
<style>html,body,#p{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden}iframe{border:0;width:100%;height:100%}</style>
</head>
<body>
<div id="p"></div>
<script>
(function () {
  var ALLOWED = ["capacitor://localhost", "ionic://localhost"];
  var METHODS = {
    cuePlaylist: 1, cueVideoById: 1, loadPlaylist: 1, loadVideoById: 1,
    playVideoAt: 1, playVideo: 1, pauseVideo: 1, stopVideo: 1, seekTo: 1,
    nextVideo: 1, previousVideo: 1, setVolume: 1, mute: 1, unMute: 1
  };
  var parentOrigin = null;
  var player = null;
  var ready = false;
  var queue = [];

  function send(msg) {
    if (!parentOrigin) return;
    msg.source = "mn-yt";
    try { parent.postMessage(msg, parentOrigin); } catch (e) {}
  }
  function snapshot() {
    if (!player || !ready) return null;
    try {
      var vd = player.getVideoData() || {};
      return {
        currentTime: player.getCurrentTime() || 0,
        duration: player.getDuration() || 0,
        playlistIndex: player.getPlaylistIndex(),
        playlist: player.getPlaylist() || null,
        videoData: { video_id: vd.video_id || "", title: vd.title || "", author: vd.author || "" },
        state: player.getPlayerState()
      };
    } catch (e) { return null; }
  }
  function run(d) {
    try { player[d.method].apply(player, Array.isArray(d.args) ? d.args : []); } catch (e) {}
  }

  setInterval(function () {
    var s = snapshot();
    if (s) send({ type: "state", state: s });
  }, 250);

  window.addEventListener("message", function (e) {
    if (ALLOWED.indexOf(e.origin) === -1) return;
    var d = e.data;
    if (!d || d.source !== "mn-app") return;
    parentOrigin = e.origin;
    if (d.type === "init") {
      send({ type: "hello" });
      if (ready) send({ type: "ready", state: snapshot() });
      return;
    }
    if (d.type === "call" && METHODS.hasOwnProperty(d.method)) {
      if (!ready) { queue.push(d); return; }
      run(d);
      send({ type: "state", state: snapshot() });
    }
  });

  window.onYouTubeIframeAPIReady = function () {
    player = new YT.Player("p", {
      width: "100%",
      height: "100%",
      playerVars: {
        controls: 0,
        modestbranding: 1,
        rel: 0,
        playsinline: 1,
        origin: location.origin,
        widget_referrer: location.origin
      },
      events: {
        onReady: function () {
          ready = true;
          queue.splice(0).forEach(run);
          send({ type: "ready", state: snapshot() });
        },
        onStateChange: function (ev) {
          send({ type: "stateChange", data: ev.data, state: snapshot() });
        },
        onError: function (ev) {
          send({ type: "error", data: ev.data });
        }
      }
    });
  };

  var s = document.createElement("script");
  s.src = "https://www.youtube.com/iframe_api";
  s.onerror = function () { send({ type: "apiError" }); };
  document.head.appendChild(s);
})();
</script>
</body>
</html>`;

export function handleYoutubeEmbed(): Response {
  return new Response(YT_EMBED_HTML, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300, s-maxage=3600",
      "referrer-policy": "strict-origin-when-cross-origin",
      "x-robots-tag": "noindex",
    },
  });
}
