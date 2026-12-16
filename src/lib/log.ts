/**
 * 간단한 서버 로거. `next start`는 요청 로그를 출력하지 않으므로 직접 남긴다.
 * 형식: 2026-12-16 22:57:33.120 INFO  [import] 메시지 key=value ...
 * LOG_LEVEL=debug|info|warn|error (기본 info)
 */
export type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function threshold(): number {
  const l = (process.env.LOG_LEVEL ?? "info").toLowerCase() as Level;
  return ORDER[l] ?? ORDER.info;
}

function ts(d = new Date()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

function fmtValue(v: unknown): string {
  if (v instanceof Error) v = v.message;
  if (typeof v === "string") return /[\s"=]/.test(v) || v === "" ? JSON.stringify(v) : v;
  if (typeof v === "number" || typeof v === "boolean" || v === null) return String(v);
  return JSON.stringify(v);
}

export function formatLine(level: Level, scope: string, msg: string, fields?: Record<string, unknown>, date?: Date): string {
  const kv = fields
    ? Object.entries(fields)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `${k}=${fmtValue(v)}`)
        .join(" ")
    : "";
  return `${ts(date)} ${level.toUpperCase().padEnd(5)} [${scope}] ${msg}${kv ? " " + kv : ""}`;
}

function emit(level: Level, scope: string, msg: string, fields?: Record<string, unknown>) {
  if (ORDER[level] < threshold()) return;
  const line = formatLine(level, scope, msg, fields);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const log = {
  debug: (scope: string, msg: string, fields?: Record<string, unknown>) => emit("debug", scope, msg, fields),
  info: (scope: string, msg: string, fields?: Record<string, unknown>) => emit("info", scope, msg, fields),
  warn: (scope: string, msg: string, fields?: Record<string, unknown>) => emit("warn", scope, msg, fields),
  error: (scope: string, msg: string, fields?: Record<string, unknown>) => emit("error", scope, msg, fields),
};
