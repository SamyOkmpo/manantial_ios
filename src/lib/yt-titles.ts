// GET /api/yt-titles?ids=a,b,c → { titles: { [videoId]: string | null } }
//
// La IFrame API de YouTube solo da los IDs de una playlist (getPlaylist()), no
// sus títulos. Los resolvemos con oEmbed (sin API key ni cuota) desde el
// servidor porque youtube.com/oembed no garantiza CORS para el navegador.
// null = video privado/eliminado o que no se pudo resolver.

const VIDEO_ID = /^[\w-]{11}$/;
const MAX_IDS = 50;

async function fetchTitle(id: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${id}`,
      )}`,
      { signal: AbortSignal.timeout(5000) },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: unknown };
    return typeof data.title === "string" && data.title ? data.title : null;
  } catch {
    return null;
  }
}

export async function handleYoutubeTitles(request: Request): Promise<Response> {
  const raw = new URL(request.url).searchParams.get("ids") ?? "";
  const ids = [...new Set(raw.split(",").filter((id) => VIDEO_ID.test(id)))].slice(0, MAX_IDS);
  if (ids.length === 0) {
    return Response.json({ titles: {} }, { status: 400 });
  }

  const results = await Promise.all(ids.map(fetchTitle));
  const titles: Record<string, string | null> = {};
  ids.forEach((id, i) => (titles[id] = results[i]));

  // Los títulos casi nunca cambian: que el edge de Vercel los guarde un día.
  return Response.json(
    { titles },
    {
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
      },
    },
  );
}
