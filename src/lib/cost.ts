import { parseRooms } from "./rooms";
import type { FlightOffer, StayOffer } from "./types";

export function nightsBetween(departDate: string | null, returnDate: string | null): number {
  if (!departDate || !returnDate) return 0;
  const a = Date.parse(departDate + "T00:00:00Z");
  const b = Date.parse(returnDate + "T00:00:00Z");
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

/** 방 그룹별 1박 가격 합계 ÷ 총원 = 1인 1박 부담액 */
export function perPersonPerNight(roomPrices: number[], totalPeople: number): number {
  if (totalPeople <= 0) return Infinity;
  return roomPrices.reduce((a, b) => a + b, 0) / totalPeople;
}

export function withinBudget(roomPrices: number[], totalPeople: number, maxPerPerson: number): boolean {
  return perPersonPerNight(roomPrices, totalPeople) <= maxPerPerson;
}

export interface CostItem {
  key: "flight" | "stay";
  label: string;
  selected: boolean;
  /** 항목 전체 금액 */
  total: number;
  /** 1인 부담액 (total / N, 소수 유지) */
  perPerson: number;
  /** 1인 부담액 중 이 항목 비중 (%) */
  share: number;
  detail: { label: string; amount: number }[];
  warnings: string[];
}

export interface CostSummary {
  people: number;
  nights: number;
  items: CostItem[];
  total: number;
  perPersonExact: number;
  /** 원 단위로 올림한 1인 부담액 */
  perPersonRounded: number;
  /** 올림으로 생기는 초과 징수액 (perPersonRounded × N − total) */
  roundingSurplus: number;
  currency: string;
}

export function computeCost(input: {
  rooms: string;
  departDate: string | null;
  returnDate: string | null;
  selectedFlight: FlightOffer | null;
  selectedStay: StayOffer | null;
}): CostSummary {
  const parsed = parseRooms(input.rooms);
  const people = parsed.ok ? parsed.total : 0;
  const nights = nightsBetween(input.departDate, input.returnDate);
  const items: CostItem[] = [];

  const f = input.selectedFlight;
  {
    const warnings: string[] = [];
    let total = 0;
    const detail: CostItem["detail"] = [];
    if (f) {
      total = f.pricePerPerson * people;
      // 사이트가 총액을 준 경우(스카이스캐너) 1인 가격은 반올림 값이므로,
      // 인원이 같다면 차이가 인원 수(원) 이하일 때 총액을 그대로 쓴다.
      const sameParty = !!f.totalPrice && people > 0 && Math.abs(f.totalPrice - total) <= people;
      if (sameParty) total = f.totalPrice!;
      detail.push({ label: `1인 왕복 ${f.airline}`, amount: f.pricePerPerson });
      detail.push({ label: `× ${people}명`, amount: total });
      if (f.totalPrice && people && !sameParty) {
        warnings.push("항공권 선택 후 인원이 바뀌었습니다. 1인 가격 × 현재 인원으로 다시 계산했습니다.");
      }
    }
    items.push({ key: "flight", label: "항공권", selected: !!f, total, perPerson: 0, share: 0, detail, warnings });
  }

  const s = input.selectedStay;
  {
    const warnings: string[] = [];
    let total = 0;
    const detail: CostItem["detail"] = [];
    if (s) {
      const n = nights || s.nights;
      total = s.perNightTotal * n;
      for (const r of s.rooms) {
        detail.push({ label: `${r.roomName ?? `${r.guests}인 방`} 1박`, amount: r.pricePerNight });
      }
      detail.push({ label: `1박 합계 × ${n}박`, amount: total });
      if (nights && s.nights !== nights) {
        warnings.push(`숙소 검색 때는 ${s.nights}박이었지만 지금 일정은 ${nights}박입니다. 1박 가격 × ${nights}박으로 다시 계산했습니다.`);
      }
      if (parsed.ok && s.rooms.reduce((a, r) => a + r.guests, 0) < people) {
        warnings.push("선택한 숙소의 수용 인원이 현재 인원보다 적습니다. 숙소를 다시 검색하세요.");
      }
    }
    items.push({ key: "stay", label: "숙소", selected: !!s, total, perPerson: 0, share: 0, detail, warnings });
  }

  const total = items.reduce((a, i) => a + i.total, 0);
  for (const i of items) {
    i.perPerson = people ? i.total / people : 0;
    i.share = total ? (i.total / total) * 100 : 0;
  }
  const perPersonExact = people ? total / people : 0;
  const perPersonRounded = Math.ceil(perPersonExact);
  const currency = f?.currency ?? s?.currency ?? "KRW";
  return {
    people,
    nights,
    items,
    total,
    perPersonExact,
    perPersonRounded,
    roundingSurplus: people ? perPersonRounded * people - total : 0,
    currency,
  };
}

export function formatMoney(n: number, currency = "KRW"): string {
  if (!Number.isFinite(n)) return "-";
  if (currency === "KRW") return `${Math.round(n).toLocaleString("ko-KR")}원`;
  return `${n.toLocaleString("ko-KR", { maximumFractionDigits: 2 })} ${currency}`;
}
