/** 크롤러 파서 공용 유틸 (순수 함수, 브라우저 의존 없음) */

export type Json = unknown;

/** JSON 트리를 깊이 우선으로 순회한다. visit이 true를 반환하면 그 노드의 자식은 건너뛴다 */
export function walk(node: Json, visit: (obj: Record<string, unknown>) => boolean | void, depth = 0): void {
  if (depth > 60 || node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) walk(n, visit, depth + 1);
    return;
  }
  const obj = node as Record<string, unknown>;
  if (visit(obj) === true) return;
  for (const k in obj) walk(obj[k], visit, depth + 1);
}

/** 점 경로로 값 읽기: get(o, "a.b.0.c") */
export function get(o: unknown, path: string): unknown {
  let cur: unknown = o;
  for (const k of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

export function firstDefined<T = unknown>(o: unknown, paths: string[]): T | undefined {
  for (const p of paths) {
    const v = get(o, p);
    if (v !== undefined && v !== null && v !== "") return v as T;
  }
  return undefined;
}

/** "₩1,234,567", "1,234원", "KRW 12,000" → 숫자. 숫자가 없으면 NaN */
export function parseMoney(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v !== "string") return NaN;
  const m = v.replace(/\s/g, "").match(/\d[\d,]*(\.\d+)?/);
  return m ? Number(m[0].replace(/,/g, "")) : NaN;
}

export function toNum(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "") return Number(v.replace(/,/g, ""));
  return NaN;
}

/** "202701100830" 또는 "2027-01-10T08:30:00" → "2027-01-10T08:30" */
export function normalizeDateTime(v: unknown): string | null {
  if (typeof v !== "string") return null;
  let m = v.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`;
  m = v.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`;
  return null;
}

/** 시각 "HH:mm"이 [from, to] 구간에 드는지. from > to면 자정을 넘는 구간 */
export function timeInRange(hhmm: string, from: string, to: string): boolean {
  if (from <= to) return hhmm >= from && hhmm <= to;
  return hhmm >= from || hhmm <= to;
}

export function stableId(...parts: (string | number | undefined)[]): string {
  const s = parts.map((p) => String(p ?? "")).join("|");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function ymd(date: string): string {
  return date.replace(/-/g, "");
}

// windows-1252에서 0x80~0x9F 자리에 오는 문자들
const CP1252: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a,
  "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97,
  "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f,
};

/**
 * UTF-8 바이트가 windows-1252로 잘못 해석된 문자열("ëŒ€í•œ")을 복구한다.
 * 모든 문자를 바이트로 되돌린 뒤 엄격한 UTF-8 디코딩에 성공할 때만 결과를 쓰므로
 * 정상 문자열(한글 등)은 그대로 둔다.
 */
export function repairMojibake(text: string): string {
  if (!/[\u0080-\u00ff]/.test(text)) return text;
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c <= 0xff) bytes[i] = c;
    else {
      const b = CP1252[text[i]];
      if (b === undefined) return text; // 1252로 표현할 수 없는 문자 → 이미 정상 문자열
      bytes[i] = b;
    }
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return text;
  }
}

/** JSON 본문 또는 Server-Sent Events(`data: {...}` 줄들)를 파싱 */
export function parseJsonOrSse(text: string): unknown[] {
  const t = text.trim();
  if (!t) return [];
  try {
    return [JSON.parse(t)];
  } catch {
    /* SSE일 수 있음 */
  }
  const out: unknown[] = [];
  for (const line of t.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    try {
      out.push(JSON.parse(line.slice(5)));
    } catch {
      /* 무시 */
    }
  }
  return out;
}
