import { boundingBox, haversineKm } from "../geo";
import type { StayOffer } from "../types";
import { collectJson, CrawlBlockedError, detectBlock, dumpDebug, embeddedJson, sleep, withPage } from "./browser";
import type { CrawlResult, StayQuery } from "./types";
import { firstDefined, get, parseMoney, toNum, walk } from "./util";

export function airbnbUrl(q: StayQuery): string {
  const bb = boundingBox(q.lat, q.lng, q.radiusKm);
  const p = new URLSearchParams({
    checkin: q.checkin,
    checkout: q.checkout,
    adults: String(q.totalPeople),
    min_bedrooms: String(q.groups.length),
    ne_lat: bb.ne.lat.toFixed(6),
    ne_lng: bb.ne.lng.toFixed(6),
    sw_lat: bb.sw.lat.toFixed(6),
    sw_lng: bb.sw.lng.toFixed(6),
    search_by_map: "true",
    search_type: "user_map_move",
    "room_types[]": "Entire home/apt",
    price_filter_input_type: "2",
    price_filter_num_nights: String(q.nights),
    currency: "KRW",
    locale: "ko",
  });
  return `https://www.airbnb.co.kr/s/homes?${p}`;
}

/** "RGVtYW5kU3RheUxpc3Rpbmc6MTIzNDU=" (DemandStayListing:12345) → "12345" */
export function decodeListingId(raw: unknown): string | null {
  if (typeof raw === "number") return String(raw);
  if (typeof raw !== "string" || !raw) return null;
  if (/^\d+$/.test(raw)) return raw;
  try {
    const dec = Buffer.from(raw, "base64").toString("utf8");
    const m = dec.match(/:(\d+)$/);
    if (m) return m[1];
  } catch {
    /* 무시 */
  }
  return null;
}

/**
 * 표시 가격 구조에서 숙박 기간 총액을 구한다.
 * Airbnb는 "₩X /박" 또는 "₩Y 총액" 형식으로 보여준다. price_filter_input_type=2면 보통 총액이다.
 */
export function extractStayTotal(priceObj: unknown, nights: number): number {
  let total = NaN;
  let perNight = NaN;
  walk(priceObj, (o) => {
    const price = firstDefined(o, ["discountedPrice", "price", "originalPrice"]);
    if (typeof price !== "string") return;
    const amount = parseMoney(price);
    if (!Number.isFinite(amount)) return;
    const qualifier = String(o.qualifier ?? o.accessibilityLabel ?? "");
    if (/박/.test(qualifier) && !/총/.test(qualifier) && !/\d+\s*박/.test(qualifier)) {
      if (!Number.isFinite(perNight)) perNight = amount;
    } else if (!Number.isFinite(total)) {
      total = amount;
    }
  });
  if (Number.isFinite(total)) return total;
  if (Number.isFinite(perNight)) return perNight * nights;
  return NaN;
}

export function parseAirbnb(bodies: unknown[], q: StayQuery): StayOffer[] {
  const out = new Map<string, StayOffer>();
  for (const body of bodies) {
    walk(body, (o) => {
      const priceObj = o.structuredDisplayPrice ?? (o.pricingQuote as Record<string, unknown> | undefined)?.structuredStayDisplayPrice;
      const listing = (o.listing ?? o.demandStayListing) as Record<string, unknown> | undefined;
      if (!priceObj || !listing || typeof listing !== "object") return;
      const id =
        decodeListingId(listing.id) ??
        decodeListingId(firstDefined(o, ["demandStayListing.id", "listingId", "propertyId"]));
      const lat = toNum(firstDefined(listing, ["coordinate.latitude", "location.coordinate.latitude", "lat"]));
      const lng = toNum(firstDefined(listing, ["coordinate.longitude", "location.coordinate.longitude", "lng"]));
      const total = extractStayTotal(priceObj, q.nights);
      if (!id || !Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(total) || total <= 0) return true;
      const name = String(
        firstDefined(o, ["title", "nameLocalized.localizedStringWithTranslationPreference", "listing.name"]) ??
          firstDefined(listing, ["name", "description.name.localizedStringWithTranslationPreference", "title"]) ??
          "Airbnb 숙소",
      );
      const subtitle = firstDefined<string>(o, ["subtitle", "listing.title"]);
      const perNightTotal = Math.round(total / q.nights);
      const ratingRaw = firstDefined(o, ["avgRatingLocalized", "avgRatingA11yLabel", "listing.avgRatingLocalized"]);
      const rating = typeof ratingRaw === "string" ? parseFloat(ratingRaw) : toNum(ratingRaw);
      const pic = firstDefined<string>(o, ["contextualPictures.0.picture", "listing.contextualPictures.0.picture"]);
      const bedInfo = ((get(o, "structuredContent.mapPrimaryLine") as { type?: string; body?: string }[] | undefined) ?? [])
        .filter((x) => x?.type === "BEDINFO" && x.body)
        .map((x) => x.body)
        .join(" · ");
      out.set(id, {
        id: `airbnb-${id}`,
        source: "airbnb",
        name: subtitle && subtitle !== name ? `${name} · ${subtitle}` : name,
        lat,
        lng,
        distanceKm: haversineKm(q.lat, q.lng, lat, lng),
        rooms: [{ guests: q.totalPeople, pricePerNight: perNightTotal, roomName: `집 전체${bedInfo ? ` (${bedInfo})` : ` (침실 ${q.groups.length}개 이상)`}` }],
        perNightTotal,
        perPersonPerNight: perNightTotal / q.totalPeople,
        nights: q.nights,
        totalPrice: Math.round(total),
        currency: "KRW",
        rating: Number.isFinite(rating) && rating > 0 ? rating : undefined,
        imageUrl: pic,
        deepLink: `https://www.airbnb.co.kr/rooms/${id}?check_in=${q.checkin}&check_out=${q.checkout}&adults=${q.totalPeople}`,
      });
      return true;
    });
  }
  return [...out.values()];
}

export async function crawlAirbnb(q: StayQuery): Promise<CrawlResult<StayOffer>> {
  const url = airbnbUrl(q);
  return withPage(async (page) => {
    const cap = collectJson(page, (u) => u.includes("/api/v3/StaysSearch") || u.includes("/api/v3/StaysMapS2Search"));
    const res = await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[itemprop="itemListElement"], [data-testid="card-container"]', { timeout: 25_000 }).catch(() => {});
    await sleep(2000);
    await cap.settle();
    cap.stop();
    const bodies = [...(await embeddedJson(page)), ...cap.bodies];
    dumpDebug("airbnb", bodies);
    const offers = parseAirbnb(bodies, q);
    if (offers.length === 0) {
      const blocked = await detectBlock(page, res?.status());
      if (blocked) throw new CrawlBlockedError(blocked);
    }
    return { offers, manualUrl: url };
  });
}
