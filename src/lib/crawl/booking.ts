import { haversineKm } from "../geo";
import type { StayOffer } from "../types";
import { collectJson, CrawlBlockedError, detectBlock, dumpDebug, embeddedJson, sleep, withPage } from "./browser";
import type { CrawlResult, StayQuery } from "./types";
import { firstDefined, get, parseMoney, toNum, walk } from "./util";

const PAGES_PER_GROUP = 2; // 그룹 크기마다 25개 × 2페이지

export function bookingUrl(q: StayQuery, adults: number, offset = 0): string {
  const p = new URLSearchParams({
    checkin: q.checkin,
    checkout: q.checkout,
    group_adults: String(adults),
    no_rooms: "1",
    group_children: "0",
    latitude: q.lat.toFixed(6),
    longitude: q.lng.toFixed(6),
    dest_type: "latlong",
    order: "distance_from_search",
    selected_currency: "KRW",
    lang: "ko",
  });
  if (offset) p.set("offset", String(offset));
  return `https://www.booking.com/searchresults.ko.html?${p}`;
}

export interface BookingHit {
  id: string;
  name: string;
  lat: number;
  lng: number;
  /** 숙박 기간 전체 가격 (방 1개) */
  priceStay: number;
  currency: string;
  roomName?: string;
  rating?: number;
  imageUrl?: string;
  link?: string;
}

/** Booking.com 검색 결과(GraphQL/Apollo 상태)에서 숙소 카드 추출 */
export function parseBooking(bodies: unknown[]): Map<string, BookingHit> {
  const out = new Map<string, BookingHit>();
  for (const body of bodies) {
    walk(body, (o) => {
      const b = o.basicPropertyData as Record<string, unknown> | undefined;
      if (!b || typeof b !== "object") return;
      const id = String(b.id ?? "");
      const lat = toNum(get(b, "location.latitude"));
      const lng = toNum(get(b, "location.longitude"));
      let price = toNum(
        firstDefined(o, [
          "priceDisplayInfoIrene.displayPrice.amountPerStay.amountUnformatted",
          "priceDisplayInfo.displayPrice.amountPerStay.amountUnformatted",
          "blocks.0.finalPrice.amount",
        ]),
      );
      if (!Number.isFinite(price)) {
        price = parseMoney(firstDefined(o, ["priceDisplayInfoIrene.displayPrice.amountPerStay.amount"]));
      }
      if (!id || !Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(price) || price <= 0) return true;
      const currency = String(
        firstDefined(o, [
          "priceDisplayInfoIrene.displayPrice.amountPerStay.currency",
          "blocks.0.finalPrice.currency",
        ]) ?? "KRW",
      );
      const rel = firstDefined<string>(b, ["photos.main.highResUrl.relativeUrl", "photos.main.lowResUrl.relativeUrl"]);
      const pageName = b.pageName as string | undefined;
      const cc = firstDefined<string>(b, ["location.countryCode"]);
      out.set(id, {
        id,
        name: String(firstDefined(o, ["displayName.text", "displayName"]) ?? b.name ?? "숙소"),
        lat,
        lng,
        priceStay: Math.round(price),
        currency,
        roomName: firstDefined<string>(o, [
          "matchingUnitConfigurations.commonConfiguration.name",
          "matchingUnitConfigurations.unitConfigurations.0.name",
        ]),
        rating: toNum(firstDefined(b, ["reviewScore.score", "reviews.totalScore"])) || undefined,
        imageUrl: rel ? `https://cf.bstatic.com${rel}` : undefined,
        link: pageName && cc ? `https://www.booking.com/hotel/${cc}/${pageName}.ko.html` : undefined,
      });
      return true;
    });
  }
  return out;
}

/**
 * 방 그룹 크기별 검색 결과를 숙소 ID로 합친다.
 * 모든 그룹 크기에 대해 결과가 있는 숙소만 남기고, 방마다 그 크기의 가격을 쓴다.
 */
export function combineBooking(
  bySize: Map<number, Map<string, BookingHit>>,
  q: StayQuery,
  linkParams: string,
): StayOffer[] {
  const sizes = [...bySize.keys()];
  if (sizes.length === 0) return [];
  const [first, ...rest] = sizes.map((s) => bySize.get(s)!);
  const offers: StayOffer[] = [];
  for (const [id, base] of first) {
    if (!rest.every((m) => m.has(id))) continue;
    const rooms = q.groups.map((g) => {
      const hit = bySize.get(g)!.get(id)!;
      return {
        guests: g,
        pricePerNight: Math.round(hit.priceStay / q.nights),
        roomName: hit.roomName ? `${hit.roomName} (${g}인)` : `${g}인 객실`,
      };
    });
    const perNightTotal = rooms.reduce((a, r) => a + r.pricePerNight, 0);
    offers.push({
      id: `booking-${id}`,
      source: "booking",
      name: base.name,
      lat: base.lat,
      lng: base.lng,
      distanceKm: haversineKm(q.lat, q.lng, base.lat, base.lng),
      rooms,
      perNightTotal,
      perPersonPerNight: perNightTotal / q.totalPeople,
      nights: q.nights,
      totalPrice: perNightTotal * q.nights,
      currency: base.currency,
      rating: base.rating,
      imageUrl: base.imageUrl,
      deepLink: base.link ? `${base.link}?${linkParams}` : bookingUrl(q, q.groups[0]),
    });
  }
  return offers;
}

export async function crawlBooking(q: StayQuery): Promise<CrawlResult<StayOffer>> {
  const sizes = [...new Set(q.groups)];
  const bySize = new Map<number, Map<string, BookingHit>>();
  const manualUrl = bookingUrl(q, q.groups[0]);
  const debug: unknown[] = [];
  await withPage(async (page) => {
    for (const size of sizes) {
      const merged = new Map<string, BookingHit>();
      for (let p = 0; p < PAGES_PER_GROUP; p++) {
        const cap = collectJson(page, (u) => u.includes("/dml/graphql"));
        const url = bookingUrl(q, size, p * 25);
        const res = await page.goto(url, { waitUntil: "domcontentloaded" });
        await page.waitForSelector('[data-testid="property-card"]', { timeout: 20_000 }).catch(() => {});
        await sleep(1500);
        await cap.settle();
        cap.stop();
        const bodies = [...(await embeddedJson(page)), ...cap.bodies];
        debug.push({ size, page: p, bodies });
        const hits = parseBooking(bodies);
        if (hits.size === 0) {
          const blocked = await detectBlock(page, res?.status());
          if (blocked) throw new CrawlBlockedError(blocked);
          break;
        }
        for (const [k, v] of hits) merged.set(k, v);
        await sleep(2500); // 같은 실행 안에서도 요청 사이에 간격을 둔다
      }
      bySize.set(size, merged);
    }
  });
  dumpDebug("booking", debug);
  const linkParams = new URLSearchParams({
    checkin: q.checkin,
    checkout: q.checkout,
    group_adults: String(q.totalPeople),
    no_rooms: String(q.groups.length),
    group_children: "0",
    selected_currency: "KRW",
  }).toString();
  return { offers: combineBooking(bySize, q, linkParams), manualUrl };
}
