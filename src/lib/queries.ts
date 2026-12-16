import { nightsBetween } from "./cost";
import type { FlightQuery, StayQuery } from "./crawl/types";
import { parseRooms } from "./rooms";
import type { Plan } from "./types";

/** 계획에서 항공권 검색 조건을 만든다. 조건이 덜 채워졌으면 이유를 돌려준다 */
export function flightQueryFor(plan: Plan): { ok: true; q: FlightQuery } | { ok: false; error: string } {
  const r = parseRooms(plan.rooms);
  if (!r.ok) return { ok: false, error: `인원 설정 오류: ${r.error}` };
  if (!plan.departDate || !plan.returnDate) return { ok: false, error: "일정(출국일·귀국일)을 먼저 지정하세요." };
  if (nightsBetween(plan.departDate, plan.returnDate) < 1) return { ok: false, error: "귀국일은 출국일 다음 날 이후여야 합니다." };
  if (!/^[A-Z]{3}$/.test(plan.originIata) || !/^[A-Z]{3}$/.test(plan.destIata)) {
    return { ok: false, error: "출발·도착 공항 IATA 코드를 입력하세요." };
  }
  return {
    ok: true,
    q: { origin: plan.originIata, dest: plan.destIata, departDate: plan.departDate, returnDate: plan.returnDate, adults: r.total },
  };
}

/** 계획에서 숙소 검색 조건을 만든다 */
export function stayQueryFor(plan: Plan): { ok: true; q: StayQuery } | { ok: false; error: string } {
  const r = parseRooms(plan.rooms);
  if (!r.ok) return { ok: false, error: `인원 설정 오류: ${r.error}` };
  if (!plan.departDate || !plan.returnDate) return { ok: false, error: "일정(출국일·귀국일)을 먼저 지정하세요." };
  const nights = nightsBetween(plan.departDate, plan.returnDate);
  if (nights < 1) return { ok: false, error: "귀국일은 출국일 다음 날 이후여야 합니다." };
  if (plan.targetLat == null || plan.targetLng == null) return { ok: false, error: "지도에서 목표 지점을 먼저 선택하세요." };
  return {
    ok: true,
    q: {
      lat: plan.targetLat,
      lng: plan.targetLng,
      radiusKm: plan.maxDistanceKm,
      checkin: plan.departDate,
      checkout: plan.returnDate,
      nights,
      groups: r.groups,
      totalPeople: r.total,
    },
  };
}
