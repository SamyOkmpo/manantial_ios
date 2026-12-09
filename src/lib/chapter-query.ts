// Opciones de query de un capítulo, COMPARTIDAS entre el lector, el sheet de
// comparar y la lectura paralela. La clave ["chapter", version, book, chapter]
// es la misma en los tres, así abrir una versión en paralelo que ya se leyó no
// vuelve a pegarle a API.Bible (cada llamada de capítulo se cobra).
import {
  BOOKS_BY_SLUG,
  getVersion,
  loadChapter,
  type BibleVersionId,
  type Chapter,
} from "@/lib/bible";
import { fetchApiChapter } from "@/lib/bible.functions";
import { readRecentApiChapter, saveRecentApiChapter } from "@/lib/api-chapter-recent";
import { isNetworkError } from "@/lib/network";

// Versión de API.Bible: siempre a la red; si la red falla, la copia reciente
// guardada en el dispositivo (ver api-chapter-recent.ts: tope de versículos y
// de días por los términos de API.Bible). Otros errores (versión deshabilitada,
// fallo de API.Bible con red) se propagan tal cual.
async function loadApiChapter(
  version: BibleVersionId,
  book: string,
  chapter: number,
  bibleId: string,
  bookOrder: number,
): Promise<Chapter | null> {
  const request = fetchApiChapter({ data: { bibleId, bookOrder, chapter } }).then((data) => {
    void saveRecentApiChapter(version, book, chapter, data);
    return data;
  });
  // Sin red de verdad, directo a la copia (la petición falla sola por detrás).
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    request.catch(() => {});
    const saved = await readRecentApiChapter(version, book, chapter);
    if (saved) return saved;
    return request;
  }
  // Red que no responde (wifi sin internet, cobertura mala): fetch no tiene
  // timeout y el lector se quedaba cargando. Si hay copia y la red tarda, se
  // muestra la copia; la petición sigue y, si llega, refresca la copia guardada.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<"slow">((resolve) => {
    timer = setTimeout(() => resolve("slow"), SLOW_NETWORK_MS);
  });
  try {
    const first = await Promise.race([request, slow]);
    if (first !== "slow") return first;
    const saved = await readRecentApiChapter(version, book, chapter);
    if (saved) {
      request.catch(() => {});
      return saved;
    }
    return await request;
  } catch (err) {
    if (isNetworkError(err)) {
      const saved = await readRecentApiChapter(version, book, chapter);
      if (saved) return saved;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

const SLOW_NETWORK_MS = 6000;

export function chapterQueryOptions(version: BibleVersionId, book: string, chapter: number) {
  const meta = getVersion(version);
  return {
    queryKey: ["chapter", version, book, chapter] as const,
    queryFn: (): Promise<Chapter | null> => {
      if (meta?.apiSource === "apibible" && meta.apiBibleId) {
        const bookMeta = BOOKS_BY_SLUG[book];
        if (!bookMeta) return Promise.resolve(null);
        return loadApiChapter(version, book, chapter, meta.apiBibleId, bookMeta.order);
      }
      return loadChapter(version, book, chapter);
    },
    // Nunca reintentar: un fallo de API.Bible no debe quemar cuota extra (cada
    // reintento es una llamada de capítulo real, ya facturada).
    retry: false,
    // networkMode "always": correr la queryFn AUNQUE navigator.onLine sea false.
    // Con el modo por defecto ("online"), al estar sin conexión React Query PAUSA
    // la query en vez de ejecutarla: nunca falla ni carga, así que —con
    // keepPreviousData— el lector se quedaba mostrando el ÚLTIMO capítulo abierto
    // con red en TODOS los capítulos siguientes. Ejecutándola siempre, offline
    // el fetch al service worker sirve el capítulo descargado/cacheado, o falla
    // de verdad (isError) y se muestra el aviso "no disponible sin conexión".
    networkMode: "always" as const,
    // El texto bíblico es INMUTABLE: una vez cargado no hay por qué recargarlo.
    // staleTime Infinity + sin refetch por foco/reconexión evita el "recargón"
    // (re-render/parpadeo del capítulo) al volver la app a primer plano o al
    // reconectar; el contenido ya en pantalla se queda quieto. Con datos en
    // caché no refetchea al montar (están "frescos" para siempre); si NO hay
    // datos, la carga inicial ocurre igual. Un fallo de carga lo sana el
    // reintento manual del lector, no un refetch por foco.
    staleTime: Infinity,
    refetchOnWindowFocus: false as const,
    refetchOnReconnect: false as const,
  };
}
