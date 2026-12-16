import { and, desc, eq, gt, inArray } from "drizzle-orm";
import fs from "node:fs";
import path from "node:path";
import { naverUrl, parseNaver } from "./crawl/naverFlight";
import { parseSkyscanner, skyscannerUrl } from "./crawl/skyscanner";
import type { FlightQuery } from "./crawl/types";
import { getDb, schema } from "./db";
import { log } from "./log";
import { getPlan, listPlans } from "./plans";
import { flightQueryFor } from "./queries";
import { SOURCE_LABEL, type FlightOffer, type FlightSource, type Plan, type SourceStatus } from "./types";

/** "열기" 버튼을 누른 뒤 확장이 보낸 결과를 받아들이는 시간 */
export const SESSION_TTL_MS = 30 * 60_000;

export const FLIGHT_IMPORT_SOURCES: FlightSource[] = ["naver", "skyscanner"];

export function searchUrlFor(source: FlightSource, q: FlightQuery): string {
  return source === "naver" ? naverUrl(q) : skyscannerUrl(q);
}

/**
 * 검색 페이지 주소에서 검색 조건을 뽑는다 (naverUrl / skyscannerUrl의 역함수).
 * 네이버: /flights/international/ICN-NRT-20270120/NRT-ICN-20270123?adult=6
 * 스카이스캐너: /transport/flights/icn/nrt/270120/270123/?adultsv2=6
 */
export function parseSearchUrl(source: FlightSource, pageUrl: string): FlightQuery | null {
  let u: URL;
  try {
    u = new URL(pageUrl);
  } catch {
    return null;
  }
  const iso = (y: string, m: string, d: string) => `${y}-${m}-${d}`;
  if (source === "naver") {
    if (!u.hostname.endsWith("flight.naver.com")) return null;
    const m = u.pathname.match(/\/flights\/international\/([A-Z]{3})-([A-Z]{3})-(\d{4})(\d{2})(\d{2})\/([A-Z]{3})-([A-Z]{3})-(\d{4})(\d{2})(\d{2})/i);
    if (!m) return null;
    const adults = Number(u.searchParams.get("adult") ?? "1");
    return {
      origin: m[1].toUpperCase(),
      dest: m[2].toUpperCase(),
      departDate: iso(m[3], m[4], m[5]),
      returnDate: iso(m[8], m[9], m[10]),
      adults: Number.isFinite(adults) && adults > 0 ? adults : 1,
    };
  }
  if (!u.hostname.endsWith("skyscanner.co.kr")) return null;
  const m = u.pathname.match(/\/transport\/flights\/([a-z]{3})\/([a-z]{3})\/(\d{2})(\d{2})(\d{2})\/(\d{2})(\d{2})(\d{2})/i);
  if (!m) return null;
  const adults = Number(u.searchParams.get("adultsv2") ?? u.searchParams.get("adults") ?? "1");
  return {
    origin: m[1].toUpperCase(),
    dest: m[2].toUpperCase(),
    departDate: iso(`20${m[3]}`, m[4], m[5]),
    returnDate: iso(`20${m[6]}`, m[7], m[8]),
    adults: Number.isFinite(adults) && adults > 0 ? adults : 1,
  };
}

const describeQuery = (q: FlightQuery) => `${q.origin}→${q.dest} ${q.departDate}~${q.returnDate} 성인 ${q.adults}명`;

/** 두 검색 조건이 다른 항목을 사람이 읽을 수 있게 나열한다. 같으면 빈 배열 */
export function queryDiff(expected: FlightQuery, actual: FlightQuery): string[] {
  const d: string[] = [];
  if (expected.origin !== actual.origin || expected.dest !== actual.dest) d.push(`구간(앱 ${expected.origin}→${expected.dest}, 사이트 ${actual.origin}→${actual.dest})`);
  if (expected.departDate !== actual.departDate) d.push(`출국일(앱 ${expected.departDate}, 사이트 ${actual.departDate})`);
  if (expected.returnDate !== actual.returnDate) d.push(`귀국일(앱 ${expected.returnDate}, 사이트 ${actual.returnDate})`);
  if (expected.adults !== actual.adults) d.push(`인원(앱 ${expected.adults}명, 사이트 ${actual.adults}명)`);
  return d;
}

type SessionRow = typeof schema.importSessions.$inferSelect;

export function createSession(planId: string, source: FlightSource, now = Date.now()): SessionRow {
  const db = getDb();
  const row = db.transaction((tx) => {
    // 같은 소스의 다른 활성 세션은 닫는다: 확장이 보낸 결과가 어느 계획 것인지 헷갈리지 않게
    tx.update(schema.importSessions)
      .set({ expiresAt: now })
      .where(and(eq(schema.importSessions.source, source), gt(schema.importSessions.expiresAt, now)))
      .run();
    return tx
      .insert(schema.importSessions)
      .values({ planId, source, createdAt: now, expiresAt: now + SESSION_TTL_MS })
      .returning()
      .get();
  });
  log.info("import", `가져오기 세션 시작: ${SOURCE_LABEL[source]}`, { plan: planId, session: row.id });
  return row;
}

export function latestSessionFor(planId: string, source: FlightSource): SessionRow | undefined {
  return getDb()
    .select()
    .from(schema.importSessions)
    .where(and(eq(schema.importSessions.planId, planId), eq(schema.importSessions.source, source)))
    .orderBy(desc(schema.importSessions.createdAt), desc(schema.importSessions.id))
    .limit(1)
    .get();
}

function activeSession(source: FlightSource, now: number): SessionRow | undefined {
  return getDb()
    .select()
    .from(schema.importSessions)
    .where(and(eq(schema.importSessions.source, source), gt(schema.importSessions.expiresAt, now)))
    .orderBy(desc(schema.importSessions.createdAt), desc(schema.importSessions.id))
    .limit(1)
    .get();
}

type Target = { ok: true; plan: Plan; session: SessionRow; q: FlightQuery } | { ok: false; reason: string; session?: SessionRow };

/**
 * 결과를 넣을 계획을 정한다.
 * 1) 앱에서 "열기"를 눌러 만든 활성 세션이 있으면 그 계획 (조건이 다르면 거부)
 * 2) 없으면 검색 조건이 같은 계획 중 가장 최근에 수정한 것 (세션을 새로 만든다)
 */
export function findTarget(source: FlightSource, pageQuery: FlightQuery, now = Date.now()): Target {
  const s = activeSession(source, now);
  if (s) {
    const plan = getPlan(s.planId);
    if (!plan) return { ok: false, reason: "가져오기를 시작한 계획이 삭제되었습니다.", session: s };
    const fq = flightQueryFor(plan);
    if (!fq.ok) return { ok: false, reason: `계획 "${plan.name}"의 조건이 완성되지 않았습니다: ${fq.error}`, session: s };
    const diff = queryDiff(fq.q, pageQuery);
    if (diff.length) {
      return { ok: false, reason: `사이트의 검색 조건이 계획 "${plan.name}"과 다릅니다: ${diff.join(", ")}`, session: s };
    }
    return { ok: true, plan, session: s, q: fq.q };
  }
  for (const plan of listPlans()) {
    const fq = flightQueryFor(plan);
    if (fq.ok && queryDiff(fq.q, pageQuery).length === 0) {
      return { ok: true, plan, session: createSession(plan.id, source, now), q: fq.q };
    }
  }
  return {
    ok: false,
    reason: `검색 조건(${describeQuery(pageQuery)})과 일치하는 계획이 없습니다. 앱의 항공권 단계에서 "${SOURCE_LABEL[source]}에서 열기"를 눌러 시작하세요.`,
  };
}

export interface ImportInput {
  source: string;
  pageUrl: string;
  bodies: unknown[];
}

export interface ImportResult {
  status: 200 | 400 | 409;
  body: { ok: boolean; message: string; planId?: string; planName?: string; count?: number; total?: number };
}

/** 최근 원본 하나를 소스별로 남긴다 (파서 확인용, 덮어씀) */
function saveLatestRaw(source: FlightSource, input: ImportInput) {
  try {
    if (process.env.TRIP_DB === ":memory:") return; // 테스트
    const dir = path.join(process.cwd(), "data", "debug");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `import-${source}-latest.json`), JSON.stringify({ receivedAt: new Date().toISOString(), ...input }));
  } catch (e) {
    log.warn("import", "원본 저장 실패", { error: e instanceof Error ? e.message : String(e) });
  }
}

export function importFlights(input: ImportInput, now = Date.now()): ImportResult {
  const source = input.source as FlightSource;
  if (!FLIGHT_IMPORT_SOURCES.includes(source)) {
    return { status: 400, body: { ok: false, message: `지원하지 않는 소스: ${input.source}` } };
  }
  if (!Array.isArray(input.bodies) || typeof input.pageUrl !== "string") {
    return { status: 400, body: { ok: false, message: "요청 형식 오류 (pageUrl, bodies 필요)" } };
  }
  saveLatestRaw(source, input);
  const label = SOURCE_LABEL[source];
  const pageQuery = parseSearchUrl(source, input.pageUrl);
  if (!pageQuery) {
    const message = `${label} 검색 결과 페이지 주소를 해석하지 못했습니다. 앱의 "열기" 버튼으로 연 페이지에서 검색하세요.`;
    log.warn("import", "거부: 페이지 주소 해석 실패", { source, url: input.pageUrl.slice(0, 150) });
    return { status: 409, body: { ok: false, message } };
  }

  const target = findTarget(source, pageQuery, now);
  const db = getDb();
  if (!target.ok) {
    if (target.session) {
      db.update(schema.importSessions)
        .set({ lastStatus: "rejected", lastMessage: target.reason, lastImportAt: now })
        .where(eq(schema.importSessions.id, target.session.id))
        .run();
    }
    log.warn("import", `거부: ${target.reason}`, { source });
    return { status: 409, body: { ok: false, message: target.reason } };
  }

  const { plan, session, q } = target;
  const parse = source === "naver" ? parseNaver : parseSkyscanner;
  const offers: FlightOffer[] = parse(input.bodies, q, input.pageUrl);

  if (offers.length === 0) {
    const message = `받은 응답 ${input.bodies.length}개에서 항공권을 찾지 못했습니다. 검색이 끝날 때까지 기다리거나, 사이트 구조가 바뀌었을 수 있습니다.`;
    log.warn("import", `${label} 0건`, { plan: plan.name, bodies: input.bodies.length });
    // 기존 결과를 지우지 않는다. 이미 저장된 결과가 있으면 세션 상태도 그대로 둔다
    if (!session.totalCount) {
      db.update(schema.importSessions).set({ lastMessage: message }).where(eq(schema.importSessions.id, session.id)).run();
    }
    return { status: 200, body: { ok: true, message, planId: plan.id, planName: plan.name, count: 0, total: session.totalCount } };
  }

  const nowIso = new Date(now).toISOString();
  const first = !session.lastImportAt || session.lastStatus !== "ok";
  const total = db.transaction((tx) => {
    const t = schema.flightOffers;
    if (first) {
      // 이 세션의 첫 결과: 이전 검색 결과를 새 결과로 교체
      tx.delete(t).where(and(eq(t.planId, plan.id), eq(t.source, source))).run();
    } else {
      // 스카이스캐너처럼 여러 번 나눠 오는 응답은 같은 id만 갱신해 합친다
      tx.delete(t)
        .where(and(eq(t.planId, plan.id), eq(t.source, source), inArray(t.id, offers.map((o) => o.id))))
        .run();
    }
    for (const o of offers) {
      tx.insert(t).values({ id: o.id, planId: plan.id, source, price: Math.round(o.pricePerPerson), data: JSON.stringify(o), fetchedAt: nowIso }).run();
    }
    const n = tx.select({ id: t.id }).from(t).where(and(eq(t.planId, plan.id), eq(t.source, source))).all().length;
    tx.update(schema.importSessions)
      .set({ lastImportAt: now, lastCount: offers.length, totalCount: n, lastStatus: "ok", lastMessage: null })
      .where(eq(schema.importSessions.id, session.id))
      .run();
    return n;
  });

  log.info("import", `${label} ${offers.length}건 저장`, { plan: plan.name, total, replaced: first });
  return {
    status: 200,
    body: { ok: true, message: `"${plan.name}"에 ${offers.length}건 저장 (총 ${total}건)`, planId: plan.id, planName: plan.name, count: offers.length, total },
  };
}

/** 항공권 탭에 보여줄 소스별 가져오기 상태 */
export function importStatusFor(planId: string, source: FlightSource, manualUrl?: string, now = Date.now()): SourceStatus {
  const s = latestSessionFor(planId, source);
  if (!s) return { source, status: "never", manualUrl };
  const active = s.expiresAt > now;
  const base = { source, manualUrl, active, expiresAt: new Date(s.expiresAt).toISOString() };
  if (s.lastStatus === "rejected") {
    return { ...base, status: "rejected", message: s.lastMessage ?? undefined, fetchedAt: s.lastImportAt ? new Date(s.lastImportAt).toISOString() : undefined };
  }
  if (s.lastStatus === "ok") {
    return { ...base, status: "ok", count: s.totalCount, fetchedAt: new Date(s.lastImportAt!).toISOString() };
  }
  if (active) return { ...base, status: "waiting", message: s.lastMessage ?? undefined };
  return { ...base, status: "never", message: s.lastMessage ?? "가져오기 시간이 지났습니다. 다시 열어 주세요." };
}
