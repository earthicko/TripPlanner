/**
 * 인원 문자열 처리.
 * "2,4" → 방 2개(2인실, 4인실), 총 6명.
 */
export type RoomsParse =
  | { ok: true; groups: number[]; total: number }
  | { ok: false; error: string };

export function parseRooms(input: string): RoomsParse {
  const s = (input ?? "").replace(/\s+/g, "");
  if (!s) return { ok: false, error: "인원을 입력하세요. 예: 6, 2,4, 2,2,2" };
  if (!/^\d+(,\d+)*$/.test(s)) {
    return { ok: false, error: "숫자를 쉼표로 구분해 입력하세요. 예: 2,4" };
  }
  const groups = s.split(",").map(Number);
  if (groups.some((n) => n < 1)) return { ok: false, error: "방마다 1명 이상이어야 합니다." };
  if (groups.some((n) => n > 16)) return { ok: false, error: "방 하나에 16명까지 입력할 수 있습니다." };
  if (groups.length > 8) return { ok: false, error: "방은 8개까지 지정할 수 있습니다." };
  return { ok: true, groups, total: groups.reduce((a, b) => a + b, 0) };
}

export function describeRooms(groups: number[]): string {
  const total = groups.reduce((a, b) => a + b, 0);
  return `방 ${groups.length}개 (${groups.map((g) => `${g}인실`).join(" + ")}) · 총 ${total}명`;
}
