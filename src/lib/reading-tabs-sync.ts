// ── Pestañas de lectura ⇄ cuenta ───────────────────────────────────────────
// Las pestañas viven en el dispositivo (reading-tabs.ts, localStorage) y se
// copian a la cuenta (tabla `reading_tabs`, migración 20261028120000) para que
// no se pierdan si se borra el almacenamiento o se reinstala, y para verlas en
// otro dispositivo. Solo viaja la lista ligera; las miniaturas son locales.
//
// Regla: gana la copia con el `rev` más nuevo (momento del último cambio local).
// - Al entrar, al volver a primer plano y al recuperar la red se BAJA la copia
//   de la cuenta; si es más nueva, se aplica (reading-tabs.applyRemoteTabs
//   protege la pestaña que el lector tiene en pantalla y las abiertas aquí
//   desde la última sincronización).
// - Los cambios locales se SUBEN con retardo (el scroll cambia la posición sin
//   parar) y al pasar a segundo plano. `save_reading_tabs` rechaza un rev viejo:
//   entonces se baja la copia nueva y se combina.
// - Primera vez de este dispositivo con esta cuenta: se JUNTAN ambas copias.
// Sin red no pasa nada: se reintenta al reconectar.

import { supabase } from "@/integrations/supabase/client";
import * as readingTabs from "@/lib/reading-tabs";

const META_KEY = "manantial.readingTabs.sync";
const PUSH_DELAY_MS = 4000;
const PULL_MIN_INTERVAL_MS = 30_000;

/** Última sincronización de ESTE dispositivo: con qué cuenta y qué rev. */
type Meta = { uid: string; rev: number };

function readMeta(): Meta | null {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY) ?? "null") as Meta | null;
    return m && typeof m.uid === "string" && typeof m.rev === "number" ? m : null;
  } catch {
    return null;
  }
}

function writeMeta(m: Meta) {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(m));
  } catch {
    /* sin sitio: se volverá a combinar la próxima vez, sin perder nada */
  }
}

type Remote = { tabs: unknown; active_id: string | null; rev: number };

const db = () => supabase as any;

async function fetchRemote(uid: string): Promise<Remote | null | undefined> {
  const { data, error } = await db()
    .from("reading_tabs")
    .select("tabs, active_id, rev")
    .eq("user_id", uid)
    .maybeSingle();
  if (error) return undefined; // sin red / sin sesión: no se sabe
  return (data as Remote | null) ?? null;
}

/** ¿El lector tiene una pestaña en pantalla? (/biblia/:libro/:capítulo) */
function readerOpen(): boolean {
  return /^\/biblia\/[^/]+\/[^/]+/.test(window.location.pathname);
}

export function startReadingTabsSync(uid: string): () => void {
  let stopped = false;
  let pushTimer: ReturnType<typeof setTimeout> | null = null;
  let busy: Promise<void> | null = null;
  let lastPull = 0;

  const localRev = () => readingTabs.getSnapshot().rev ?? 0;

  /** Una operación a la vez (bajar y subir a la vez podría pisarse). */
  const serial = (fn: () => Promise<void>): Promise<void> => {
    const run = (busy ?? Promise.resolve()).then(fn).catch((err) => {
      console.warn("[reading-tabs-sync]", err);
    });
    busy = run;
    return run;
  };

  async function push(): Promise<void> {
    if (stopped) return;
    const meta = readMeta();
    // Nunca combinada con esta cuenta: primero bajar y juntar.
    if (meta?.uid !== uid) return pull(true);
    const snap = readingTabs.getSnapshot();
    const rev = snap.rev ?? 0;
    if (rev <= meta.rev) return;
    const { data, error } = await db().rpc("save_reading_tabs", {
      p_tabs: snap.tabs.map(readingTabs.toSyncedTab),
      p_active_id: snap.activeId,
      p_rev: rev,
    });
    if (error) return; // se reintenta en el próximo cambio / al reconectar
    const res = data as { applied: boolean; rev: number } | null;
    if (res?.applied) {
      writeMeta({ uid, rev });
    } else {
      // Otro dispositivo subió algo más nuevo: bajarlo y combinar.
      await pull(true);
    }
  }

  async function pull(force = false): Promise<void> {
    if (stopped) return;
    if (!force && Date.now() - lastPull < PULL_MIN_INTERVAL_MS) return;
    lastPull = Date.now();
    const remote = await fetchRemote(uid);
    if (remote === undefined || stopped) return;
    const meta = readMeta();
    const firstTime = meta?.uid !== uid;

    if (!remote) {
      // La cuenta aún no tiene pestañas: subir las de aquí (si hay).
      if (readingTabs.getSnapshot().tabs.length === 0) {
        writeMeta({ uid, rev: localRev() });
        return;
      }
      if (firstTime) writeMeta({ uid, rev: 0 });
      return push();
    }

    const remoteRev = Number(remote.rev) || 0;
    const remoteState = { tabs: remote.tabs, activeId: remote.active_id, rev: remoteRev };
    if (firstTime) {
      const differs = readingTabs.applyRemoteTabs(remoteState, "union", 0, readerOpen());
      writeMeta({ uid, rev: remoteRev });
      if (differs) await push();
      return;
    }
    if (remoteRev > localRev()) {
      const differs = readingTabs.applyRemoteTabs(remoteState, "replace", meta.rev, readerOpen());
      writeMeta({ uid, rev: remoteRev });
      if (differs) await push();
      return;
    }
    if (localRev() > meta.rev) await push();
  }

  const schedulePush = () => {
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushTimer = null;
      void serial(push);
    }, PUSH_DELAY_MS);
  };
  const flushPush = () => {
    if (pushTimer) {
      clearTimeout(pushTimer);
      pushTimer = null;
    }
    void serial(push);
  };

  const unsubscribe = readingTabs.subscribe(() => {
    const meta = readMeta();
    if (meta?.uid === uid && localRev() <= meta.rev) return;
    schedulePush();
  });
  const onVisibility = () => {
    if (document.visibilityState === "hidden") flushPush();
    else void serial(() => pull());
  };
  const onOnline = () => void serial(() => pull(true));
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", onOnline);

  void serial(() => pull(true));

  return () => {
    stopped = true;
    if (pushTimer) clearTimeout(pushTimer);
    unsubscribe();
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("online", onOnline);
  };
}
