// Registro pequeño de lo que le pasa a la sesión en ESTE dispositivo (nov.
// 2026): renovaciones del token (bien / error y su código), cierres que el
// usuario no pidió y avisos de «Tu sesión se cerró». Sirve para saber POR QUÉ
// se cerró una sesión (p. ej. `refresh_token_already_used` = se presentó un
// token ya rotado) en vez de adivinar. Se ve en Perfil → Acerca de →
// Diagnóstico. Solo códigos y horas: nunca tokens ni datos personales.

const KEY = "manantial.authlog";
const MAX = 30;

export type AuthLogEntry = { t: number; ev: string; detail?: string };

export function logAuth(ev: string, detail?: string): void {
  try {
    const list = readAuthLog();
    list.push({ t: Date.now(), ev, ...(detail ? { detail: detail.slice(0, 120) } : {}) });
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
  } catch {
    /* sin almacenamiento: no es imprescindible */
  }
}

export function readAuthLog(): AuthLogEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as AuthLogEntry[]) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Texto para copiar y enviar (sugerencia / soporte). */
export function authLogText(): string {
  return readAuthLog()
    .map((e) => {
      const d = new Date(e.t);
      const p = (n: number) => String(n).padStart(2, "0");
      const when = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
      return `${when} ${e.ev}${e.detail ? ` (${e.detail})` : ""}`;
    })
    .join("\n");
}
