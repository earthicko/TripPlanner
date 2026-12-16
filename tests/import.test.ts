import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it, beforeEach } from "vitest";
import { naverUrl } from "@/lib/crawl/naverFlight";
import { skyscannerUrl } from "@/lib/crawl/skyscanner";
import { parseJsonOrSse } from "@/lib/crawl/util";
import { getDb, schema } from "@/lib/db";
import { createSession, importFlights, importStatusFor, parseSearchUrl, queryDiff } from "@/lib/flightImport";
import { formatLine } from "@/lib/log";
import { computeCost } from "@/lib/cost";
import { createPlan, deletePlan, listPlans, updatePlan } from "@/lib/plans";
import { getFlights } from "@/lib/search";

const require = createRequire(import.meta.url);
const TripLib = require("../extension/lib.js");

const q = { origin: "ICN", dest: "NRT", departDate: "2027-01-20", returnDate: "2027-01-23", adults: 6 };
const naverBodies = parseJsonOrSse(fs.readFileSync(path.join(__dirname, "fixtures", "naver-stream.txt"), "utf8"));

function freshPlan(name: string) {
  const p = createPlan(name);
  return updatePlan(p.id, { rooms: "2,4", departDate: q.departDate, returnDate: q.returnDate, originIata: "ICN", destIata: "NRT", outTimeFrom: "00:00", outTimeTo: "23:59", retTimeFrom: "00:00", retTimeTo: "23:59" })!;
}

beforeEach(() => {
  for (const p of listPlans()) deletePlan(p.id);
  getDb().delete(schema.importSessions).run();
});

describe("parseSearchUrl", () => {
  it("naverUrl / skyscannerUrl의 역함수", () => {
    expect(parseSearchUrl("naver", naverUrl(q))).toEqual(q);
    expect(parseSearchUrl("skyscanner", skyscannerUrl(q))).toEqual(q);
  });
  it("인원 파라미터가 없으면 1명, 다른 사이트·형식은 null", () => {
    expect(parseSearchUrl("naver", "https://flight.naver.com/flights/international/ICN-NRT-20270120/NRT-ICN-20270123")?.adults).toBe(1);
    expect(parseSearchUrl("naver", "https://flight.naver.com/")).toBeNull();
    expect(parseSearchUrl("skyscanner", naverUrl(q))).toBeNull();
    expect(parseSearchUrl("naver", "not a url")).toBeNull();
  });
  it("queryDiff는 다른 항목을 알려 준다", () => {
    expect(queryDiff(q, q)).toEqual([]);
    const d = queryDiff(q, { ...q, returnDate: "2027-01-24", adults: 2 });
    expect(d).toHaveLength(2);
    expect(d[0]).toContain("귀국일");
    expect(d[1]).toContain("인원");
  });
});

describe("importFlights", () => {
  it("세션이 있으면 그 계획에 저장하고, 첫 가져오기는 기존 결과를 교체한다", () => {
    const plan = freshPlan("도쿄");
    createSession(plan.id, "naver");
    expect(importStatusFor(plan.id, "naver").status).toBe("waiting");

    const r = importFlights({ source: "naver", pageUrl: naverUrl(q), bodies: naverBodies });
    expect(r.status).toBe(200);
    expect(r.body.count).toBe(6);
    expect(r.body.planName).toBe("도쿄");
    const st = importStatusFor(plan.id, "naver");
    expect(st).toMatchObject({ status: "ok", count: 6, active: true });
    expect(getFlights(plan).offers).toHaveLength(6);

    // 같은 세션에서 다시 오면 같은 id만 갱신 (중복 없음)
    importFlights({ source: "naver", pageUrl: naverUrl(q), bodies: naverBodies });
    expect(getFlights(plan).totalCount).toBe(6);

    // 새 세션의 첫 결과는 교체: 1건만 보내면 1건만 남는다
    createSession(plan.id, "naver");
    const one = structuredClone(naverBodies[0]) as { fareMappings: unknown[] };
    one.fareMappings = one.fareMappings.slice(0, 1);
    importFlights({ source: "naver", pageUrl: naverUrl(q), bodies: [one] });
    expect(getFlights(plan).totalCount).toBe(1);
  });

  it("검색 조건이 계획과 다르면 거부하고 사유를 세션에 남긴다", () => {
    const plan = freshPlan("도쿄");
    createSession(plan.id, "naver");
    const r = importFlights({ source: "naver", pageUrl: naverUrl({ ...q, adults: 2 }), bodies: naverBodies });
    expect(r.status).toBe(409);
    expect(r.body.message).toContain("인원");
    const st = importStatusFor(plan.id, "naver");
    expect(st.status).toBe("rejected");
    expect(st.message).toContain("인원");
    expect(getFlights(plan).totalCount).toBe(0);
  });

  it("세션이 없으면 검색 조건이 같은 계획을 찾아 저장하고, 없으면 거부한다", () => {
    expect(importFlights({ source: "naver", pageUrl: naverUrl(q), bodies: naverBodies }).status).toBe(409);
    const plan = freshPlan("자동 연결");
    const r = importFlights({ source: "naver", pageUrl: naverUrl(q), bodies: naverBodies });
    expect(r.status).toBe(200);
    expect(r.body.planId).toBe(plan.id);
  });

  it("결과가 없는 응답은 기존 결과를 지우지 않는다", () => {
    const plan = freshPlan("도쿄");
    createSession(plan.id, "naver");
    importFlights({ source: "naver", pageUrl: naverUrl(q), bodies: naverBodies });
    const r = importFlights({ source: "naver", pageUrl: naverUrl(q), bodies: [{ unrelated: true }] });
    expect(r.status).toBe(200);
    expect(r.body.count).toBe(0);
    expect(getFlights(plan).totalCount).toBe(6);
  });

  it("새 세션은 같은 소스의 다른 계획 세션을 닫는다", () => {
    const a = freshPlan("A");
    const b = freshPlan("B");
    createSession(a.id, "skyscanner");
    createSession(b.id, "skyscanner");
    expect(importStatusFor(a.id, "skyscanner").active).toBe(false);
    expect(importStatusFor(b.id, "skyscanner").active).toBe(true);
  });

  it("잘못된 요청", () => {
    expect(importFlights({ source: "booking", pageUrl: "", bodies: [] }).status).toBe(400);
    expect(importFlights({ source: "naver", pageUrl: "https://flight.naver.com/", bodies: [] }).status).toBe(409);
  });
});

describe("스카이스캐너 실제 응답 (성인 6명 검색)", () => {
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "skyscanner.json"), "utf8"));
  const sq = { origin: "ICN", dest: "NRT", departDate: "2027-02-19", returnDate: "2027-02-21", adults: 6 };

  it("price.raw는 6명 총액: 1인 가격은 6으로 나누고 총액은 그대로", () => {
    const plan = createPlan("스카이");
    updatePlan(plan.id, { rooms: "6", departDate: sq.departDate, returnDate: sq.returnDate, originIata: "ICN", destIata: "NRT" });
    const r = importFlights({ source: "skyscanner", pageUrl: fx.pageUrl, bodies: fx.bodies });
    expect(r.status).toBe(200);
    expect(r.body.count).toBe(3);
    const offers = getFlights(listPlans()[0]).offers;
    const first = offers.find((o) => o.totalPrice === 3_015_300)!;
    expect(first.pricePerPerson).toBe(502_550);
    expect(first.outbound.depart).toBe("2027-02-19T08:35");
    // 나누어떨어지지 않는 총액: 결과 합계는 사이트 총액과 같아야 한다
    const odd = offers.find((o) => o.totalPrice === 2_935_002)!;
    expect(odd.pricePerPerson).toBe(489_167);
    const c = computeCost({ rooms: "6", departDate: sq.departDate, returnDate: sq.returnDate, selectedFlight: odd, selectedStay: null });
    expect(c.items[0].total).toBe(2_935_002);
    expect(c.items[0].warnings).toEqual([]);
  });
});

describe("log.formatLine", () => {
  it("시각, 수준, 범위, 메시지, key=value", () => {
    const line = formatLine("info", "import", "네이버 6건 저장", { plan: "도쿄 테스트", total: 6, skip: undefined }, new Date(2026, 11, 16, 22, 57, 33, 120));
    expect(line).toBe('2026-12-16 22:57:33.120 INFO  [import] 네이버 6건 저장 plan="도쿄 테스트" total=6');
  });
});

describe("Firefox 확장 lib.js", () => {
  it("API·페이지 URL로 소스를 판별한다", () => {
    expect(TripLib.sourceForApiUrl("https://flight-api.naver.com/flight/international/searchFlights")).toBe("naver");
    expect(TripLib.sourceForApiUrl("https://www.skyscanner.co.kr/g/radar/api/v2/web-unified-search/")).toBe("skyscanner");
    expect(TripLib.sourceForApiUrl("https://flight-api.naver.com/graphql")).toBeNull();
    expect(TripLib.sourceForPageUrl(naverUrl(q))).toBe("naver");
    expect(TripLib.sourceForPageUrl(skyscannerUrl(q))).toBe("skyscanner");
  });

  it("청크를 UTF-8로 합치고 SSE를 파싱한다 (한글이 청크 경계에서 잘려도 정상)", () => {
    const text = fs.readFileSync(path.join(__dirname, "fixtures", "naver-stream.txt"), "utf8");
    const bytes = new TextEncoder().encode(text);
    const chunks = [];
    for (let i = 0; i < bytes.length; i += 777) chunks.push(bytes.slice(i, i + 777).buffer);
    const decoded = TripLib.decodeChunks(chunks);
    expect(decoded).toBe(text);
    expect(TripLib.looksRelevant("naver", decoded)).toBe(true);
    expect(TripLib.parseBody(decoded)).toEqual(naverBodies);
  });

  it("탭별로 묶어서 한 번에 보낸다", () => {
    const timers: (() => void)[] = [];
    const fake = { set: (f: () => void) => timers.push(f), clear: () => {} };
    const sent: { tabId: number; items: unknown[] }[] = [];
    const b = TripLib.createBatcher(1500, (tabId: number, p: { items: unknown[] }) => sent.push({ tabId, items: p.items }), fake);
    b.add(1, "skyscanner", "u", [1]);
    b.add(1, "skyscanner", "u", [2, 3]);
    b.add(2, "naver", "v", [9]);
    expect(sent).toHaveLength(0);
    timers.at(-2)!(); // 탭 1의 마지막 타이머
    timers.at(-1)!();
    expect(sent).toEqual([
      { tabId: 1, items: [1, 2, 3] },
      { tabId: 2, items: [9] },
    ]);
    // 같은 탭에서 페이지가 바뀌면 이전 묶음을 바로 보낸다
    b.add(3, "naver", "a", [1]);
    b.add(3, "naver", "b", [2]);
    expect(sent.at(-1)).toEqual({ tabId: 3, items: [1] });
  });

  it("모인 크기가 한도를 넘으면 기다리지 않고 바로 보낸다", () => {
    const fake = { set: () => 0, clear: () => {} };
    const sent: unknown[][] = [];
    const b = TripLib.createBatcher(1500, (_: number, p: { items: unknown[] }) => sent.push(p.items), fake, 100);
    b.add(1, "naver", "u", ["a"], 60);
    expect(sent).toHaveLength(0);
    b.add(1, "naver", "u", ["b"], 60);
    expect(sent).toEqual([["a", "b"]]);
    b.add(1, "naver", "u", ["c"], 10);
    expect(sent).toHaveLength(1);
  });

  it("기본 타이머는 setTimeout을 전역 함수로 호출한다 (브라우저의 this 검사 재현)", () => {
    const realSet = globalThis.setTimeout;
    const realClear = globalThis.clearTimeout;
    const calls: unknown[] = [];
    // 브라우저처럼 this가 전역이 아니면 TypeError
    globalThis.setTimeout = function (this: unknown, f: () => void) {
      if (this !== undefined && this !== globalThis) throw new TypeError("'setTimeout' called on an object that does not implement interface Window.");
      calls.push(f);
      return 1;
    } as unknown as typeof setTimeout;
    globalThis.clearTimeout = function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
    } as unknown as typeof clearTimeout;
    try {
      const sent: unknown[] = [];
      const b = TripLib.createBatcher(1500, (_: number, p: { items: unknown[] }) => sent.push(p.items));
      expect(() => b.add(1, "naver", "u", [1])).not.toThrow();
      expect(() => b.add(1, "naver", "u", [2])).not.toThrow();
      (calls.at(-1) as () => void)();
      expect(sent).toEqual([[1, 2]]);
    } finally {
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
    }
  });

  it("서버 주소 정규화", () => {
    expect(TripLib.normalizeServer("http://localhost:3000/")).toBe("http://localhost:3000");
    expect(TripLib.normalizeServer("")).toBe("http://localhost:3000");
  });
});
