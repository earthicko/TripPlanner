import type { FlightLeg, FlightOffer } from "../types";
import type { FlightQuery } from "./types";
import { toNum, ymd } from "./util";

export function naverUrl(q: FlightQuery): string {
  return (
    `https://flight.naver.com/flights/international/` +
    `${q.origin}-${q.dest}-${ymd(q.departDate)}/${q.dest}-${q.origin}-${ymd(q.returnDate)}` +
    `?adult=${q.adults}&fareType=Y`
  );
}

interface NaverPoint {
  airportCode?: string;
  date?: string; // YYYYMMDD
  time?: string; // HHmm
}
interface NaverSegment {
  departure?: NaverPoint;
  arrival?: NaverPoint;
  marketingCarrier?: { airlineCode?: string; flightNumber?: string };
}
interface NaverItinerary {
  itineraryId: string;
  sequence?: number;
  duration?: number; // 초
  segments?: NaverSegment[];
}
interface NaverFare {
  fareType?: string;
  adult?: { totalFare?: number | string; tax?: number | string; qCharge?: number | string };
}
interface NaverFareMapping {
  itineraryIds?: string;
  fares?: NaverFare[];
}
interface NaverStream {
  status?: { airlinesCodeMap?: Record<string, string>; isCompleted?: boolean };
  itineraries?: NaverItinerary[];
  fareMappings?: NaverFareMapping[];
}

const dt = (p?: NaverPoint) =>
  p?.date && p.time && /^\d{8}$/.test(p.date) && /^\d{4}$/.test(p.time)
    ? `${p.date.slice(0, 4)}-${p.date.slice(4, 6)}-${p.date.slice(6, 8)}T${p.time.slice(0, 2)}:${p.time.slice(2, 4)}`
    : null;

function toLeg(it: NaverItinerary): FlightLeg | null {
  const segs = it.segments ?? [];
  if (segs.length === 0) return null;
  const first = segs[0];
  const last = segs[segs.length - 1];
  const depart = dt(first.departure);
  const arrive = dt(last.arrival);
  if (!depart || !arrive) return null;
  return {
    from: first.departure?.airportCode ?? "",
    to: last.arrival?.airportCode ?? "",
    depart,
    arrive,
    stops: segs.length - 1,
    durationMin: it.duration ? Math.round(it.duration / 60) : undefined,
    flightNos: segs.map((s) => `${s.marketingCarrier?.airlineCode ?? ""}${s.marketingCarrier?.flightNumber ?? ""}`).join(", "),
  };
}

/**
 * 성인 1인 최저 총액. 일반 성인 운임(A01)을 우선하고,
 * 특정 카드 결제 조건 운임(A01/Bxx)은 일반 운임이 없을 때만 쓴다.
 * totalFare는 세금·유류할증료 포함 금액이다.
 */
function cheapestAdult(fares: NaverFare[]): number {
  const pick = (list: NaverFare[]) =>
    list.reduce((min, f) => {
      const v = toNum(f.adult?.totalFare);
      return Number.isFinite(v) && v > 0 && v < min ? v : min;
    }, Infinity);
  const general = pick(fares.filter((f) => f.fareType === "A01"));
  return Number.isFinite(general) ? general : pick(fares);
}

/**
 * 네이버 항공권 searchFlights 스트림(text/event-stream) 파서.
 * { status: { airlinesCodeMap }, itineraries: [편 정보], fareMappings: [{ itineraryIds: "가는편ID-오는편ID", fares: [...] }] }
 */
export function parseNaver(bodies: unknown[], q: FlightQuery, deepLink: string): FlightOffer[] {
  const offers = new Map<string, FlightOffer>();
  for (const raw of bodies) {
    const body = raw as NaverStream;
    if (!body || !Array.isArray(body.itineraries) || !Array.isArray(body.fareMappings)) continue;
    const airlines = body.status?.airlinesCodeMap ?? {};
    const byId = new Map(body.itineraries.map((it) => [it.itineraryId, it]));
    for (const fm of body.fareMappings) {
      const [outId, retId] = (fm.itineraryIds ?? "").split("-");
      const outIt = byId.get(outId);
      const retIt = byId.get(retId);
      if (!outIt || !retIt) continue;
      const outbound = toLeg(outIt);
      const inbound = toLeg(retIt);
      if (!outbound || !inbound) continue;
      const price = cheapestAdult(fm.fares ?? []);
      if (!Number.isFinite(price)) continue;
      const codes = [...new Set([...(outIt.segments ?? []), ...(retIt.segments ?? [])].map((s) => s.marketingCarrier?.airlineCode ?? ""))].filter(Boolean);
      const id = `naver-${outId}-${retId}`;
      const prev = offers.get(id);
      if (prev && prev.pricePerPerson <= price) continue;
      offers.set(id, {
        id,
        source: "naver",
        airline: codes.map((c) => airlines[c] ?? c).join(" / "),
        outbound,
        inbound,
        pricePerPerson: price,
        totalPrice: price * q.adults,
        currency: "KRW",
        deepLink,
      });
    }
  }
  return [...offers.values()];
}
