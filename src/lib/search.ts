import { and, eq } from "drizzle-orm";
import { crawlAirbnb, airbnbUrl } from "./crawl/airbnb";
import { bookingUrl, crawlBooking } from "./crawl/booking";
import { CrawlBlockedError } from "./crawl/browser";
import type { CrawlResult } from "./crawl/types";
import { timeInRange } from "./crawl/util";
import { getDb, schema } from "./db";
import { importStatusFor, searchUrlFor } from "./flightImport";
import { haversineKm } from "./geo";
import { log } from "./log";
import { flightQueryFor, stayQueryFor } from "./queries";
import { cooldownRemainingSec, finishRun, lastRunFor, tryStartRun } from "./rateLimit";
import { parseRooms } from "./rooms";
import { SOURCE_LABEL, type CrawlSource, type FlightOffer, type FlightSource, type Plan, type SourceStatus, type StayOffer, type StaySource } from "./types";

export { flightQueryFor, stayQueryFor };

export const FLIGHT_SOURCES: FlightSource[] = ["naver", "skyscanner"];
export const STAY_SOURCES: StaySource[] = ["booking", "airbnb"];

const TIMEOUT_MS = 120_000; // 소스별 전체 크롤링 제한 시간

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${ms / 1000}초 안에 끝나지 않아 중단했습니다.`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Playwright 오류 메시지를 화면에 보여줄 한두 줄로 줄인다 */
export function friendlyError(e: unknown): string {
  const raw = (e instanceof Error ? e.message : String(e)).replace(/\u001b\[[0-9;]*m/g, "");
  if (/error while loading shared libraries|Host system is missing dependencies/i.test(raw)) {
    return "크롤링용 브라우저(Chromium)를 실행할 수 없습니다. 시스템 라이브러리가 없습니다: sudo npx playwright install-deps chromium 을 실행하세요.";
  }
  if (/Executable doesn't exist/i.test(raw)) {
    return "크롤링용 브라우저가 설치되지 않았습니다: npx playwright install chromium 을 실행하세요.";
  }
  if (/Timeout \d+ms exceeded/i.test(raw)) return "페이지 응답 시간이 초과되었습니다.";
  if (/net::ERR_/i.test(raw)) return `네트워크 오류: ${raw.match(/net::ERR_[A-Z_]+/)?.[0]}`;
  const first = raw.split("\n")[0];
  return first.length > 300 ? first.slice(0, 300) + "…" : first;
}

type Table = typeof schema.flightOffers | typeof schema.stayOffers;

/** 1분 제한을 지키며 크롤링하고, 성공한 소스는 그 계획의 캐시를 교체한다 */
async function runSource<T extends { id: string }>(
  source: CrawlSource,
  planId: string,
  manualUrl: string,
  table: Table,
  priceOf: (o: T) => number,
  crawl: () => Promise<CrawlResult<T>>,
): Promise<SourceStatus> {
  const label = SOURCE_LABEL[source];
  const start = tryStartRun(source, planId);
  if (!start.ok) {
    log.info("crawl", `${label} 1분 제한으로 건너뜀`, { retryAfterSec: start.retryAfterSec });
    return { source, status: "cooldown", retryAfterSec: start.retryAfterSec, message: `1분 제한: ${start.retryAfterSec}초 후 다시 시도하세요.`, manualUrl };
  }
  const t0 = Date.now();
  log.info("crawl", `${label} 크롤링 시작`, { plan: planId });
  try {
    const res = await withTimeout(crawl(), TIMEOUT_MS);
    const now = new Date().toISOString();
    const db = getDb();
    db.transaction((tx) => {
      tx.delete(table).where(and(eq(table.planId, planId), eq(table.source, source))).run();
      for (const o of res.offers) {
        tx.insert(table).values({ id: o.id, planId, source, price: Math.round(priceOf(o)), data: JSON.stringify(o), fetchedAt: now }).run();
      }
    });
    const message = res.offers.length ? undefined : "검색 결과가 없거나 페이지 구조를 읽지 못했습니다.";
    finishRun(start.runId, { status: "ok", count: res.offers.length, message, manualUrl: res.manualUrl });
    log[res.offers.length ? "info" : "warn"]("crawl", `${label} 크롤링 완료`, { count: res.offers.length, ms: Date.now() - t0 });
    return { source, status: "ok", count: res.offers.length, fetchedAt: now, message, manualUrl: res.manualUrl };
  } catch (e) {
    const blocked = e instanceof CrawlBlockedError;
    const message = friendlyError(e);
    log.error("crawl", `${label} 크롤링 ${blocked ? "차단됨" : "실패"}`, { ms: Date.now() - t0, error: message });
    if (!blocked) log.debug("crawl", "상세 오류", { stack: e instanceof Error ? e.stack : String(e) });
    finishRun(start.runId, { status: blocked ? "blocked" : "error", message, manualUrl });
    return { source, status: blocked ? "blocked" : "error", message, manualUrl };
  }
}

function statusFor(source: CrawlSource, planId: string, manualUrl?: string): SourceStatus {
  const run = lastRunFor(source, planId);
  const retryAfterSec = cooldownRemainingSec(source);
  if (!run) return { source, status: "never", retryAfterSec, manualUrl };
  return {
    source,
    status: run.status === "running" ? "skipped" : (run.status as SourceStatus["status"]),
    message: run.status === "running" ? "크롤링 진행 중" : (run.message ?? undefined),
    fetchedAt: new Date(run.startedAt).toISOString(),
    count: run.count ?? undefined,
    retryAfterSec,
    manualUrl: run.manualUrl ?? manualUrl,
  };
}

// ---------- 항공권 ----------

export function filterFlights(offers: FlightOffer[], plan: Pick<Plan, "outTimeFrom" | "outTimeTo" | "retTimeFrom" | "retTimeTo">) {
  return offers
    .filter(
      (o) =>
        timeInRange(o.outbound.depart.slice(11, 16), plan.outTimeFrom, plan.outTimeTo) &&
        timeInRange(o.inbound.depart.slice(11, 16), plan.retTimeFrom, plan.retTimeTo),
    )
    .sort((a, b) => a.pricePerPerson - b.pricePerPerson);
}

export function getFlights(plan: Plan) {
  const rows = getDb().select().from(schema.flightOffers).where(eq(schema.flightOffers.planId, plan.id)).all();
  const all = rows.map((r) => JSON.parse(r.data) as FlightOffer);
  const fq = flightQueryFor(plan);
  const offers = filterFlights(all, plan);
  return {
    offers,
    totalCount: all.length,
    excludedCount: all.length - offers.length,
    queryError: fq.ok ? null : fq.error,
    statuses: FLIGHT_SOURCES.map((s) => importStatusFor(plan.id, s, fq.ok ? searchUrlFor(s, fq.q) : undefined)),
  };
}

// ---------- 숙소 ----------

export async function refreshStays(plan: Plan): Promise<SourceStatus[]> {
  const sq = stayQueryFor(plan);
  if (!sq.ok) throw new Error(sq.error);
  const q = sq.q;
  return Promise.all([
    runSource<StayOffer>("booking", plan.id, bookingUrl(q, q.groups[0]), schema.stayOffers, (o) => o.perNightTotal, () => crawlBooking(q)),
    runSource<StayOffer>("airbnb", plan.id, airbnbUrl(q), schema.stayOffers, (o) => o.perNightTotal, () => crawlAirbnb(q)),
  ]);
}

export type StayExclusion = "distance" | "price" | "capacity";

/** 현재 계획 조건(목표 지점·반경·1인 가격·인원)으로 숙소를 거른다 */
export function filterStays(offers: StayOffer[], plan: Plan) {
  const r = parseRooms(plan.rooms);
  const people = r.ok ? r.total : 0;
  const excluded: Record<StayExclusion, number> = { distance: 0, price: 0, capacity: 0 };
  const kept: StayOffer[] = [];
  for (const o0 of offers) {
    const o = { ...o0 };
    if (plan.targetLat != null && plan.targetLng != null) {
      o.distanceKm = haversineKm(plan.targetLat, plan.targetLng, o.lat, o.lng);
    }
    const capacity = o.rooms.reduce((a, x) => a + x.guests, 0);
    o.perPersonPerNight = people ? o.perNightTotal / people : Infinity;
    if (capacity < people) excluded.capacity++;
    else if (o.distanceKm > plan.maxDistanceKm) excluded.distance++;
    else if (o.perPersonPerNight > plan.maxPricePerPerson) excluded.price++;
    else kept.push(o);
  }
  kept.sort((a, b) => a.perPersonPerNight - b.perPersonPerNight);
  return { kept, excluded };
}

export function getStays(plan: Plan) {
  const rows = getDb().select().from(schema.stayOffers).where(eq(schema.stayOffers.planId, plan.id)).all();
  const all = rows.map((r) => JSON.parse(r.data) as StayOffer);
  const sq = stayQueryFor(plan);
  const { kept, excluded } = filterStays(all, plan);
  return {
    offers: kept,
    totalCount: all.length,
    excluded,
    queryError: sq.ok ? null : sq.error,
    statuses: STAY_SOURCES.map((s) =>
      statusFor(s, plan.id, sq.ok ? (s === "booking" ? bookingUrl(sq.q, sq.q.groups[0]) : airbnbUrl(sq.q)) : undefined),
    ),
  };
}
