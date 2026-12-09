import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import fs from "fs";
import path from "path";
import {
  BOOKS_BY_SLUG,
  getVersion,
  parseReference,
  type BibleVersionId,
  type BookData,
} from "@/lib/bible";
import { getRequest } from "@tanstack/react-start/server";
import { clientIp, rateLimited, withinLimit } from "@/lib/rate-limit.server";

export type ExploreKeyword = {
  word: string;
  original: string;
  strong: string;
  meaning: string;
};

/** Persona NOMBRADA en el versículo (sección «Personajes» de Contexto). */
export type ExplorePerson = {
  name: string;
  /** Quién es y qué papel tiene en ESTE versículo (una frase). */
  who: string;
  /** Algo más de su historia (2-3 frases), al desplegar la tarjeta. */
  story?: string;
  /** 2-3 citas clave donde aparece ("Juan 19:39"), se abren como salto. */
  refs?: string[];
};

export type ExploreContext = {
  before: string;
  theme: string;
  historical?: string;
  application: string;
  people?: ExplorePerson[];
  /** Presente = los personajes ya se buscaron (aunque no haya ninguno). Los
   *  análisis guardados antes no lo tienen: se piden aparte (explorePeople). */
  peopleV?: number;
};

const PEOPLE_VERSION = 1;

/** Texto del versículo para el mensaje a la IA, SOLO de versiones locales: el
 *  de API.Bible (NBLA, NVI…) no se pasa a terceros (su licencia es solo de
 *  Manantial). Sin él bastan la referencia y el original. */
function promptVerseText(version: string, text: string): string | null {
  const meta = getVersion(version as BibleVersionId);
  return meta && !meta.apiSource ? text : null;
}
const MAX_PEOPLE = 6;

/** Saneado de lo que devuelve la IA: solo tarjetas con nombre y descripción. */
function cleanPeople(raw: unknown): ExplorePerson[] {
  if (!Array.isArray(raw)) return [];
  const str = (v: unknown, max: number) =>
    typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;
  const out: ExplorePerson[] = [];
  for (const p of raw) {
    if (!p || typeof p !== "object") continue;
    const o = p as Record<string, unknown>;
    const name = str(o.name, 60);
    const who = str(o.who, 300);
    if (!name || !who) continue;
    const refs = Array.isArray(o.refs)
      ? o.refs
          .map((r) => str(r, 40))
          .filter((r): r is string => !!r)
          .slice(0, 3)
      : [];
    out.push({ name, who, story: str(o.story, 900), refs });
    if (out.length >= MAX_PEOPLE) break;
  }
  return out;
}

// Reglas de la sección «Personajes» (las comparten el análisis completo y la
// petición aparte para análisis guardados antes de existir esta sección).
const PEOPLE_RULES = `REGLAS DE "people" (personajes):
- Incluye SOLO a personas cuyo NOMBRE PROPIO aparece escrito en este versículo (p. ej. Nicodemo, David, Pablo, Sara). No incluyas a quien solo se menciona con un pronombre o un título sin nombre ("el rey", "el discípulo"), ni pueblos o grupos (fariseos, israelitas), ni lugares.
- NO incluyas a Dios (Dios, YHWH, el Señor, el Padre, el Espíritu Santo) ni a Jesús/Cristo: ya los trata el resto del análisis.
- Si el nombre lo llevan varias personas en la Biblia (Juan, María, Santiago, Herodes, Simón, Zacarías…), identifica CUÁL es por el contexto del pasaje y dilo ("Juan el Bautista", "María Magdalena"). Si no se puede saber con seguridad, dilo en "who" en lugar de adivinar.
- Escribe solo datos que estén en la Biblia o que sean consenso histórico; no inventes detalles, fechas ni parentescos.
- "name": el nombre como se escribe en español (forma de la NBLA).
- "who": UNA frase (máx. 25 palabras): quién es y qué papel tiene en este versículo.
- "story": 2-3 frases con lo esencial de su historia en la Biblia.
- "refs": 2-3 citas clave donde aparece, DISTINTAS de este versículo, con el nombre del libro en español y el formato "Libro capítulo:versículo" (p. ej. "Juan 19:39", "1 Samuel 16:13").
- Si el versículo no nombra a nadie que cumpla esto, "people" es [].`;

async function askGeminiJson<T>(apiKey: string, prompt: string): Promise<T> {
  const response = await generateWithFallback(apiKey, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      maxOutputTokens: 8192,
      temperature: 0.3,
      responseMimeType: "application/json",
    },
  });
  const raw = (await response.json()) as {
    candidates: Array<{ content: { parts: Array<{ text: string }> } }>;
  };
  const text = raw.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  try {
    return JSON.parse(text) as T;
  } catch {
    // Strip markdown code fences if present, then extract JSON object
    const stripped = text
      .replace(/```(?:json)?\s*/gi, "")
      .replace(/```/g, "")
      .trim();
    const match = stripped.match(/\{[\s\S]*\}/);
    if (!match) throw new Error("Respuesta de IA no válida");
    return JSON.parse(match[0]) as T;
  }
}

export type VerseAnalysis = {
  meaning: string;
  keywords: ExploreKeyword[];
  context: ExploreContext;
  cached: boolean;
};

/**
 * Modelos de Gemini en orden de preferencia. Si uno falla (retirado, saturado o sin cuota),
 * se prueba el siguiente. `GEMINI_MODELS` (lista separada por comas) los cambia sin tocar código.
 * Los alias `-latest` los mantiene Google apuntando al modelo vigente: son la última red.
 */
// Oct. 2026: gemini-3.5-flash pasó a gemini-3.6-flash (Google pidió llamarlo directamente).
const DEFAULT_MODELS = [
  "gemini-3.6-flash",
  "gemini-flash-latest",
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
];
const MODEL_TIMEOUT_MS = 25_000;

/** «Buscar por idea»: su PROPIA lista, con el modelo ligero primero. Google
 *  cuenta el cupo por modelo y proyecto: así no gasta el de Explorar.
 *  `GEMINI_IDEA_MODELS` en Vercel la cambia sin tocar código. */
const IDEA_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.6-flash"];

function modelList(envValue: string | undefined, fallback: string[]): string[] {
  const list = envValue
    ?.split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  return list && list.length > 0 ? list : fallback;
}

/** Filtros de seguridad EXPLÍCITOS de Gemini (dic. 2026, revisión de la App
 *  Store): bloquea acoso, odio y contenido sexual de nivel medio o más. Lo
 *  «peligroso» solo en nivel alto: la Biblia narra guerras y muertes, y con
 *  un umbral más bajo se cortaban explicaciones normales de esos pasajes. Una
 *  respuesta bloqueada llega sin texto y se trata como cualquier fallo. */
const SAFETY_SETTINGS = [
  { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
  { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
  { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
  { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_ONLY_HIGH" },
];

async function generateWithFallback(
  apiKey: string,
  body: unknown,
  models: string[] = modelList(process.env.GEMINI_MODELS, DEFAULT_MODELS),
): Promise<Response> {
  let last: Response | null = null;
  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...(body as object), safetySettings: SAFETY_SETTINGS }),
          signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
        },
      );
      // 400 = petición mal formada: otro modelo fallaría igual.
      if (res.ok || res.status === 400) return res;
      console.warn(`[explore] ${model} respondió ${res.status}; probando el siguiente modelo`);
      last = res;
    } catch (e) {
      console.warn(
        `[explore] ${model} no respondió (${(e as Error).name}); probando el siguiente modelo`,
      );
    }
  }
  return last ?? new Response(null, { status: 503 });
}

// Tope diario de Explorar (dic. 2026): análisis NUEVOS de Gemini por persona
// (los guardados no cuentan), más bajo para invitados, y por IP (crear
// invitados en serie no lo salta). Contador en Supabase: rate-limit.server.ts.
const DAY = 24 * 60 * 60;
const EXPLORE_DAILY_ACCOUNT = 30;
const EXPLORE_DAILY_GUEST = 10;
const EXPLORE_DAILY_IP = 80;

async function checkExploreQuota(context: {
  userId: string;
  claims: Record<string, unknown>;
}): Promise<void> {
  const guest = context.claims?.is_anonymous === true;
  const max = guest ? EXPLORE_DAILY_GUEST : EXPLORE_DAILY_ACCOUNT;
  const [userOk, ipOk] = await Promise.all([
    withinLimit("explore-user", context.userId, DAY, max),
    withinLimit("explore-ip", clientIp(), DAY, EXPLORE_DAILY_IP),
  ]);
  if (!userOk || !ipOk) {
    rateLimited(
      guest
        ? `Hoy ya exploraste ${EXPLORE_DAILY_GUEST} versículos nuevos, el máximo sin cuenta. Crea tu cuenta para tener más, o vuelve mañana. Los versículos ya explorados se siguen abriendo.`
        : "Llegaste al máximo de versículos nuevos que se pueden explorar hoy. Vuelve mañana; los que ya exploraste se siguen abriendo.",
    );
  }
}

const inputSchema = z.object({
  book: z.string().min(1).max(64),
  chapter: z.number().int().min(1).max(200),
  verse: z.number().int().min(1).max(200),
  version: z.string().min(1).max(32),
  verseText: z.string().min(1).max(3000),
  reference: z.string().min(1).max(120),
});

export const exploreVerse = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => inputSchema.parse(d))
  .handler(async ({ data, context }): Promise<VerseAnalysis> => {
    const { supabase } = context;

    // 1. Cache-first: check DB (version-independent — theological meaning is the same)
    const { data: cached } = await (supabase as any)
      .from("verse_analyses")
      .select("meaning, keywords, context")
      .eq("book", data.book)
      .eq("chapter", data.chapter)
      .eq("verse", data.verse)
      .maybeSingle();

    if (cached) {
      return {
        meaning: cached.meaning,
        keywords: cached.keywords as ExploreKeyword[],
        context: cached.context as ExploreContext,
        cached: true,
      };
    }

    // 2. Tope diario (solo lo que de verdad pide a Gemini: lo guardado no cuenta).
    await checkExploreQuota(context);

    // 2b. Check if AI is enabled globally
    const { data: aiFlag } = await (supabase as any)
      .from("app_config")
      .select("value")
      .eq("key", "ai_enabled")
      .maybeSingle();
    if (aiFlag && (aiFlag as any).value === "false") {
      throw new Error("La función de IA está temporalmente desactivada.");
    }

    // 3. Load interlinear data for the verse (original language: Hebrew OT, Greek NT)
    let interlinearText = "";
    try {
      const booksIndex = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), "src/data/bibles/index.json"), "utf-8"),
      ) as Array<{ slug: string; testament: string }>;
      const bookMeta = booksIndex.find((b) => b.slug === data.book);
      if (bookMeta) {
        const lang = bookMeta.testament === "ot" ? "he" : "gr";
        const interlinearPath = path.join(
          process.cwd(),
          "public/bibles/interlinear",
          lang,
          `${data.book}.json`,
        );
        if (fs.existsSync(interlinearPath)) {
          const bookData = JSON.parse(fs.readFileSync(interlinearPath, "utf-8")) as {
            chapters: Array<{
              c: number;
              verses: Array<{
                v: number;
                words: Array<{
                  original: string;
                  lemma: string;
                  strong: string;
                  translation: string;
                  morphologyDesc: string;
                }>;
              }>;
            }>;
          };
          const chapter = bookData.chapters.find((ch) => ch.c === data.chapter);
          const verse = chapter?.verses.find((v) => v.v === data.verse);
          if (verse) {
            const words = verse.words
              .filter((w) => w.original)
              .map((w) => {
                const parts = [`original: ${w.original}`];
                if (w.lemma) parts.push(`lemma: ${w.lemma}`);
                if (w.strong) parts.push(`strong: ${w.strong}`);
                if (w.translation) parts.push(`traducción literal: ${w.translation}`);
                if (w.morphologyDesc) parts.push(`morfología: ${w.morphologyDesc}`);
                return `{ ${parts.join(", ")} }`;
              });
            interlinearText = `\nTexto original palabra por palabra (${lang === "he" ? "hebreo" : "griego"}):\n${words.join("\n")}`;
          }
        }
      }
    } catch {
      // Si no se puede cargar el interlinear, continúa sin él
    }

    // 4. Generate with Gemini API
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY no está configurada en el servidor.");
    }

    const prompt = `Eres un estudioso bíblico experto. Analiza este versículo y responde SOLO con JSON válido, sin texto adicional.

━━━ REGLAS CRÍTICAS (léelas con cuidado) ━━━

1. JERARQUÍA DE FUENTES — respétala en este orden:
   a) PRIMERO: el texto interlinear hebreo/griego que se te da abajo. Es tu fuente principal e inapelable.
   b) SEGUNDO (solo como referencia de vocabulario en español): usa el estilo y la terminología de la NBLA (Nueva Biblia de las Américas). La NBLA tiene español latinoamericano moderno y es fiel al texto original.
   c) PROHIBIDO: NO uses vocabulario de Reina Valera (RVR60/RVR95), ni de versiones con arcaísmos. Si el interlinear y la NBLA difieren en matiz, el interlinear manda.

2. NOMBRES PROPIOS Y TETRAGRAMATÓN — regla especial:
   - Para nombres propios (divinos, personales, geográficos), usa la transliteración, no la traducción convencional.
   - Para יהוה (Strong H3068): el campo "word" debe ser exactamente "YHWH". En el "meaning" explica que son cuatro consonantes (Yod-He-Vav-He) sin vocales originales, que la pronunciación exacta es desconocida, que las traducciones lo sustituyen por "Señor" (en mayúsculas pequeñas) siguiendo la tradición judía de no pronunciar el nombre, y que la raíz hebrea *hayah* ("ser/existir") lo vincula con la autoexistencia eterna de Dios.
   - NUNCA uses "Señor" como campo "word" para H3068 — eso es la sustitución, no el nombre.

3. CAMPO "word" — FORMA CANÓNICA OBLIGATORIA (excepto nombres propios, ver regla 2):
   - Verbos: SIEMPRE en INFINITIVO. Deriva el infinitivo del campo "lemma" del interlinear.
   - Sustantivos/adjetivos: SIEMPRE en singular nominativo (forma base).
   - NUNCA uses formas conjugadas como "airaos", "amad", "oíd", "sed", "tened", "fuisteis".
   - NUNCA uses formas con "vosotros". SIEMPRE usa español latinoamericano neutro.
   - CORRECTO: "enojarse", "pecar", "amor", "fe", "sol"
   - INCORRECTO: "enójense", "airaos", "pequéis", "el amor de Dios"

4. CAMPO "meaning" en keywords: Explica la riqueza semántica del término original. No copies el campo "word". No uses caracteres hebreos/griegos crudos en este campo — escríbelos en cursiva con asteriscos (*orgizomai*) si los necesitas mencionar.

5. CAMPO "meaning" raíz: No pegues caracteres hebreos/griegos ni códigos Strong. Explica los conceptos en español claro y teológicamente sólido. Ejemplo: en vez de "יהוה" escribe "el nombre personal de Dios".

6. ESPAÑOL LATINOAMERICANO NEUTRO en todo: sin "vosotros", sin "oís", sin arcaísmos de versiones antiguas. El vocabulario de la NBLA es tu guía de registro, el texto original es tu guía de contenido.

━━━ EJEMPLO de keyword CORRECTO vs INCORRECTO ━━━
INCORRECTO → { "word": "Airaos", "original": "ὀργίζεσθε", ... }
CORRECTO   → { "word": "enojarse", "original": "ὀργίζεσθε", "strong": "G3710", "meaning": "El verbo *orgizomai* describe una ira que hierve internamente. El imperativo presente indica una acción continua o estado, no un acto puntual. El texto reconoce que la ira es una emoción humana real, no la condena — lo que importa es cómo se maneja." }

━━━ VERSÍCULO A ANALIZAR ━━━
Referencia: ${data.reference}${
      promptVerseText(data.version, data.verseText)
        ? `\nTexto en español (solo para reconocer nombres; el análisis se basa en el original): ${data.verseText}`
        : ""
    }${interlinearText}

━━━ FORMATO DE RESPUESTA ━━━
{
  "meaning": "Explicación profunda del versículo en 3-4 oraciones. Ancla en el texto original y su teología. Nunca pegues caracteres hebreos/griegos ni códigos Strong aquí.",
  "keywords": [
    {
      "word": "infinitivo del verbo o forma base del sustantivo en español neutro",
      "original": "palabra en hebreo o griego exactamente como aparece en el interlinear",
      "strong": "H1234 o G5678",
      "meaning": "riqueza semántica de esta palabra en su idioma original, matices que la traducción no captura"
    }
  ],
  "context": {
    "before": "Qué está pasando antes de este versículo en el capítulo y libro",
    "theme": "Tema principal del pasaje donde aparece este versículo",
    "historical": "Trasfondo histórico relevante: quién escribió, a quién, cuándo y qué pasaba. Omite este campo si no hay información histórica significativa.",
    "application": "Cómo aplicar este versículo a la vida cristiana hoy",
    "people": [
      { "name": "nombre", "who": "quién es y su papel aquí", "story": "lo esencial de su historia", "refs": ["Libro 1:1"] }
    ]
  }
}

${PEOPLE_RULES}

Incluye 3-5 palabras clave. Solo JSON, sin markdown ni texto adicional.`;

    const analysis = await askGeminiJson<{
      meaning: string;
      keywords: ExploreKeyword[];
      context: ExploreContext;
    }>(apiKey, prompt);
    analysis.context = {
      ...analysis.context,
      people: cleanPeople(analysis.context?.people),
      peopleV: PEOPLE_VERSION,
    };

    // 5. Save to cache (upsert in case of concurrent requests)
    await (supabase as any).from("verse_analyses").upsert(
      {
        book: data.book,
        chapter: data.chapter,
        verse: data.verse,
        meaning: analysis.meaning,
        keywords: analysis.keywords,
        context: analysis.context,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "book,chapter,verse" },
    );

    return {
      meaning: analysis.meaning,
      keywords: analysis.keywords,
      context: analysis.context,
      cached: false,
    };
  });

/**
 * Personajes de un versículo cuyo análisis se guardó ANTES de existir esa
 * sección (su contexto no tiene `peopleV`). Se piden solo ellos —una llamada
 * pequeña— la primera vez que alguien abre «Contexto», y se guardan en el
 * mismo análisis para todos.
 */
export const explorePeople = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => inputSchema.parse(d))
  .handler(async ({ data, context }): Promise<ExplorePerson[]> => {
    const { supabase } = context;
    const { data: row } = await (supabase as any)
      .from("verse_analyses")
      .select("context")
      .eq("book", data.book)
      .eq("chapter", data.chapter)
      .eq("verse", data.verse)
      .maybeSingle();
    const current = (row?.context ?? null) as ExploreContext | null;
    if (current?.peopleV) return current.people ?? [];

    const { data: aiFlag } = await (supabase as any)
      .from("app_config")
      .select("value")
      .eq("key", "ai_enabled")
      .maybeSingle();
    if (aiFlag && (aiFlag as any).value === "false") {
      throw new Error("La función de IA está temporalmente desactivada.");
    }
    await checkExploreQuota(context);
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY no está configurada en el servidor.");

    const prompt = `Eres un estudioso bíblico experto. Responde SOLO con JSON válido, sin texto adicional, en español latinoamericano neutro (sin "vosotros").

Versículo: ${data.reference}${
      promptVerseText(data.version, data.verseText) ? `\nTexto: ${data.verseText}` : ""
    }

${PEOPLE_RULES}

Formato: { "people": [ { "name": "", "who": "", "story": "", "refs": [""] } ] }`;

    const res = await askGeminiJson<{ people?: unknown }>(apiKey, prompt);
    const people = cleanPeople(res?.people);
    if (current) {
      await (supabase as any)
        .from("verse_analyses")
        .update({
          context: { ...current, people, peopleV: PEOPLE_VERSION },
          updated_at: new Date().toISOString(),
        })
        .eq("book", data.book)
        .eq("chapter", data.chapter)
        .eq("verse", data.verse);
    }
    return people;
  });

// ─── Buscar por idea ──────────────────────────────────────────────────────────
// La IA SOLO propone citas («Mateo 22:14»): la app comprueba que existan y pone
// el texto real de la Biblia (de la versión que se lee si es local; si es de
// API.Bible, de una local, sin gastar su cuota ni pasar su texto a terceros).
// Caché compartida por consulta (60 días) y tope diario por persona.

const IDEA_DAILY_LIMIT = 25;
const IDEA_TEXT_FALLBACK: BibleVersionId = "rvg";

export type IdeaResult = {
  book: string;
  bookName: string;
  chapter: number;
  verse: number;
  text: string;
  /** Por qué la IA cree que es este (≤ 14 palabras). */
  why: string;
  /** Si el texto viene de otra versión (la que se lee es de API.Bible). */
  textVersion?: string;
};

export const searchByIdea = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ query: z.string().min(3).max(160), version: z.string().min(1).max(32) }).parse(d),
  )
  .handler(async ({ data, context }): Promise<{ results: IdeaResult[]; limited?: boolean }> => {
    const supa = context.supabase as any;
    const qNorm = data.query
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();

    type Raw = { ref: string; why?: string };
    let refs: Raw[] | null = null;
    try {
      const { data: cached } = await supa.rpc("get_idea_search", { p_query: qNorm });
      if (Array.isArray(cached)) refs = cached as Raw[];
    } catch {
      /* sin migración: se pregunta sin caché */
    }

    if (!refs) {
      try {
        const { data: allowed, error } = await supa.rpc("use_idea_search", {
          p_limit: IDEA_DAILY_LIMIT,
        });
        if (!error && allowed === false) return { results: [], limited: true };
      } catch {
        /* sin migración: sin tope */
      }
      // Clave aparte opcional (otro proyecto de Google = otro cupo completo).
      const apiKey = process.env.GEMINI_IDEA_API_KEY || process.env.GEMINI_API_KEY;
      if (!apiKey) throw new Error("GEMINI_API_KEY no está configurada en el servidor.");
      const prompt = `Eres un buscador de la Biblia en español. Alguien busca un versículo a partir de una idea, un tema o una frase que recuerda a medias:

«${data.query}»

Devuelve SOLO JSON: {"refs":[{"ref":"Libro capítulo:versículo","why":"..."}]}
- Hasta 6 citas, de la más a la menos probable. Si es una frase conocida, la primera es ESE versículo exacto.
- "ref": un solo versículo, nombre del libro en español como en la NBLA (p. ej. "Mateo 22:14", "1 Corintios 13:4", "Salmos 23:1"). Nada de rangos.
- "why": por qué encaja, en 14 palabras como mucho, sin citar el texto.
- Solo versículos que EXISTAN y digan de verdad eso; si no estás seguro, pon menos citas. No inventes.`;
      const res = await generateWithFallback(
        apiKey,
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            maxOutputTokens: 700,
            temperature: 0.2,
            responseMimeType: "application/json",
          },
        },
        modelList(process.env.GEMINI_IDEA_MODELS, IDEA_MODELS),
      );
      if (!res.ok) throw new Error("La búsqueda por idea no está disponible ahora.");
      const raw = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = raw.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      let parsed: { refs?: unknown } = {};
      try {
        parsed = JSON.parse(text.replace(/```(?:json)?/gi, "").trim());
      } catch {
        parsed = {};
      }
      refs = (Array.isArray(parsed.refs) ? parsed.refs : [])
        .map((r) => r as Raw)
        .filter((r) => typeof r?.ref === "string")
        .slice(0, 6)
        .map((r) => ({
          ref: r.ref.slice(0, 40),
          why: typeof r.why === "string" ? r.why.slice(0, 120) : "",
        }));
      try {
        await supa.rpc("put_idea_search", { p_query: qNorm, p_refs: refs });
      } catch {
        /* sin migración */
      }
    }

    // Texto real: versión local que se lee o, si es de API.Bible, la de respaldo.
    const reading = getVersion(data.version as BibleVersionId);
    const local =
      reading && reading.apiSource !== "apibible" && reading.dataDir
        ? reading
        : getVersion(IDEA_TEXT_FALLBACK);
    const req = getRequest();
    const origin = process.env.APP_ORIGIN || (req ? new URL(req.url).origin : "");
    const bookCache = new Map<string, BookData | null>();
    const loadBook = async (slug: string) => {
      if (!bookCache.has(slug)) {
        try {
          const r = await fetch(`${origin}/bibles/${local!.dataDir}/${slug}.json`);
          bookCache.set(slug, r.ok ? ((await r.json()) as BookData) : null);
        } catch {
          bookCache.set(slug, null);
        }
      }
      return bookCache.get(slug) ?? null;
    };

    const results: IdeaResult[] = [];
    const seen = new Set<string>();
    for (const r of refs) {
      const p = parseReference(r.ref.replace(/-\d+$/, ""));
      if (!p || !p.verse) continue;
      const key = `${p.slug}-${p.chapter}-${p.verse}`;
      if (seen.has(key)) continue;
      const book = local && origin ? await loadBook(p.slug) : null;
      const v = book?.chapters.find((c) => c.c === p.chapter)?.verses.find((x) => x.v === p.verse);
      if (!v) continue; // la cita no existe: se descarta
      seen.add(key);
      results.push({
        book: p.slug,
        bookName: BOOKS_BY_SLUG[p.slug]?.name ?? p.slug,
        chapter: p.chapter,
        verse: p.verse,
        text: v.t,
        why: r.why ?? "",
        ...(local && local.id !== reading?.id ? { textVersion: local.short } : {}),
      });
    }
    return { results };
  });
