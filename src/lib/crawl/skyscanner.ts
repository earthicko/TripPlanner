import type { FlightLeg, FlightOffer } from "../types";
import type { FlightQuery } from "./types";
import { firstDefined, normalizeDateTime, parseMoney, stableId, toNum, walk } from "./util";

const yymmdd = (d: string) => d.slice(2).replace(/-/g, "");

export function skyscannerUrl(q: FlightQuery): string {
  return (
    `https://www.skyscanner.co.kr/transport/flights/${q.origin.toLowerCase()}/${q.dest.toLowerCase()}/` +
    `${yymmdd(q.departDate)}/${yymmdd(q.returnDate)}/` +
    `?adultsv2=${q.adults}&cabinclass=economy&childrenv2=&rtn=1&preferdirects=false&currency=KRW&market=KR&locale=ko-KR`
  );
}

function toLeg(l: Record<string, unknown>): FlightLeg | null {
  const depart = normalizeDateTime(firstDefined(l, ["departure", "departureDateTime", "departureTime"]));
  const arrive = normalizeDateTime(firstDefined(l, ["arrival", "arrivalDateTime", "arrivalTime"]));
  if (!depart || !arrive) return null;
  const segs = (l.segments as Record<string, unknown>[] | undefined) ?? [];
  const stops = toNum(firstDefined(l, ["stopCount", "stops"]));
  return {
    from: String(firstDefined(l, ["origin.displayCode", "origin.id", "originDisplayCode", "origin"]) ?? ""),
    to: String(firstDefined(l, ["destination.displayCode", "destination.id", "destinationDisplayCode", "destination"]) ?? ""),
    depart,
    arrive,
    stops: Number.isFinite(stops) ? stops : Math.max(0, segs.length - 1),
    durationMin: toNum(firstDefined(l, ["durationInMinutes", "duration"])) || undefined,
    flightNos:
      segs
        .map((s) => `${firstDefined(s, ["marketingCarrier.alternateId", "marketingCarrier.displayCode"]) ?? ""}${s.flightNumber ?? ""}`)
        .filter(Boolean)
        .join(", ") || undefined,
  };
}

function carrierName(legs: Record<string, unknown>[]): string {
  const names = new Set<string>();
  for (const l of legs) {
    const m = firstDefined<Record<string, unknown>[]>(l, ["carriers.marketing"]);
    if (Array.isArray(m)) m.forEach((c) => c?.name && names.add(String(c.name)));
  }
  return [...names].join(" / ") || "항공사 미상";
}

/**
 * 스카이스캐너 web-unified-search 응답 파서.
 * itinerary = { id, price: { raw | amount | formatted }, legs: [출국, 귀국] }
 * price.raw는 검색 인원 전체의 총액이다 (2026-12 실제 응답: 성인 6명 검색 시 사이트에 표시된 6명 가격과 같음).
 * 그래서 총액을 그대로 쓰고 1인 가격은 인원으로 나눈다.
 */
export function parseSkyscanner(bodies: unknown[], q: FlightQuery, deepLink: string): FlightOffer[] {
  const offers = new Map<string, FlightOffer>();
  for (const body of bodies) {
    walk(body, (o) => {
      const legs = o.legs as Record<string, unknown>[] | undefined;
      if (!Array.isArray(legs) || legs.length !== 2 || typeof legs[0] !== "object") return;
      const outbound = toLeg(legs[0]);
      const inbound = toLeg(legs[1]);
      if (!outbound || !inbound) return;
      let price = toNum(firstDefined(o, ["price.raw", "price.amount", "rawPrice"]));
      if (!Number.isFinite(price)) price = parseMoney(firstDefined(o, ["price.formatted", "formattedPrice"]));
      if (!Number.isFinite(price) || price <= 0) {
        const po = (o.pricingOptions as Record<string, unknown>[] | undefined)?.[0];
        price = toNum(firstDefined(po, ["price.amount", "price.raw"]));
      }
      if (!Number.isFinite(price) || price <= 0) return true;
      price = Math.round(price);
      const id = "sky-" + stableId(outbound.flightNos ?? outbound.depart, outbound.depart, inbound.flightNos ?? inbound.depart, inbound.depart);
      const prev = offers.get(id);
      if (prev && prev.totalPrice <= price) return true;
      const adults = Math.max(1, q.adults);
      offers.set(id, {
        id,
        source: "skyscanner",
        airline: carrierName(legs),
        outbound,
        inbound,
        pricePerPerson: Math.round(price / adults),
        totalPrice: price,
        currency: "KRW",
        deepLink,
      });
      return true;
    });
  }
  return [...offers.values()];
}
