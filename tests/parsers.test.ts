import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeListingId, extractStayTotal, parseAirbnb } from "@/lib/crawl/airbnb";
import { combineBooking, parseBooking, type BookingHit } from "@/lib/crawl/booking";
import { parseNaver } from "@/lib/crawl/naverFlight";
import { parseSkyscanner } from "@/lib/crawl/skyscanner";
import type { FlightQuery, StayQuery } from "@/lib/crawl/types";
import { normalizeDateTime, parseJsonOrSse, parseMoney, repairMojibake } from "@/lib/crawl/util";

const fx = (name: string) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", name), "utf8"));

const stayQ: StayQuery = {
  lat: 35.6812,
  lng: 139.7671,
  radiusKm: 3,
  checkin: "2027-01-20",
  checkout: "2027-01-23",
  nights: 3,
  groups: [2, 4],
  totalPeople: 6,
};

describe("util", () => {
  it("parseMoney / normalizeDateTime", () => {
    expect(parseMoney("₩1,141,101")).toBe(1141101);
    expect(parseMoney("총액 ₩12,000원")).toBe(12000);
    expect(normalizeDateTime("202701200830")).toBe("2027-01-20T08:30");
    expect(normalizeDateTime("2027-01-20T08:30:00")).toBe("2027-01-20T08:30");
  });
  it("repairMojibake: 잘못 디코딩된 UTF-8만 복구하고 정상 문자열은 그대로 둔다", () => {
    const broken = Buffer.from("대한항공 café", "utf8").toString("latin1");
    expect(repairMojibake(broken)).toBe("대한항공 café");
    expect(repairMojibake("íŒŒë\u009d¼íƒ€í•\u00adê³µ")).toBe("파라타항공"); // 실제 응답에서 본 형태 (cp1252)
    for (const ok of ["대한항공", "café", "plain ascii", "₩1,000"]) expect(repairMojibake(ok)).toBe(ok);
  });
});

describe("Booking.com 파서 (실제 응답 일부, 2026-12 수집)", () => {
  const data = fx("booking.json") as Record<string, unknown[]>;

  it("숙소 ID·좌표·숙박 총액(KRW)을 읽는다", () => {
    const hits = parseBooking(data["2"]);
    expect(hits.size).toBeGreaterThan(0);
    for (const h of hits.values()) {
      expect(h.id).toMatch(/^\d+$/);
      expect(h.lat).toBeGreaterThan(35);
      expect(h.lng).toBeGreaterThan(139);
      expect(h.priceStay).toBeGreaterThan(10_000);
      expect(h.currency).toBe("KRW");
      expect(h.name.length).toBeGreaterThan(0);
    }
  });

  it("방 크기별 결과를 같은 숙소끼리 합친다", () => {
    const h2: BookingHit = { id: "1", name: "A", lat: 35.68, lng: 139.77, priceStay: 300_000, currency: "KRW" };
    const h4: BookingHit = { ...h2, priceStay: 600_000 };
    const only2: BookingHit = { ...h2, id: "2" };
    const bySize = new Map([
      [2, new Map([["1", h2], ["2", only2]])],
      [4, new Map([["1", h4]])],
    ]);
    const offers = combineBooking(bySize, stayQ, "x=1");
    expect(offers).toHaveLength(1); // 4인실 결과가 없는 숙소 2는 제외
    const o = offers[0];
    expect(o.rooms.map((r) => [r.guests, r.pricePerNight])).toEqual([
      [2, 100_000],
      [4, 200_000],
    ]);
    expect(o.perNightTotal).toBe(300_000);
    expect(o.perPersonPerNight).toBe(50_000);
    expect(o.totalPrice).toBe(900_000);
  });

  it("2,2,2 구성은 2인실 가격을 방 3개에 적용한다", () => {
    const h: BookingHit = { id: "1", name: "A", lat: 35.68, lng: 139.77, priceStay: 300_000, currency: "KRW" };
    const offers = combineBooking(new Map([[2, new Map([["1", h]])]]), { ...stayQ, groups: [2, 2, 2] }, "");
    expect(offers[0].rooms).toHaveLength(3);
    expect(offers[0].perNightTotal).toBe(300_000);
  });
});

describe("Airbnb 파서 (실제 응답 일부, 2026-12 수집)", () => {
  it("base64 ID를 숫자 ID로 바꾼다", () => {
    expect(decodeListingId("RGVtYW5kU3RheUxpc3Rpbmc6MTIzNDU=")).toBe("12345");
    expect(decodeListingId("777")).toBe("777");
  });

  it("총액(할인가 우선)을 읽고 박 수로 나눈다", () => {
    const offers = parseAirbnb(fx("airbnb.json"), stayQ);
    expect(offers.length).toBeGreaterThan(0);
    for (const o of offers) {
      expect(o.id).toMatch(/^airbnb-\d+$/);
      expect(o.perNightTotal).toBe(Math.round(o.totalPrice / 3));
      expect(o.rooms[0].guests).toBe(6);
      expect(o.distanceKm).toBeLessThan(10);
      expect(o.deepLink).toContain("/rooms/");
    }
  });

  it("1박 가격 표시도 처리한다", () => {
    expect(extractStayTotal({ primaryLine: { price: "₩100,000", qualifier: "/박" } }, 3)).toBe(300_000);
    expect(extractStayTotal({ primaryLine: { discountedPrice: "₩250,000", originalPrice: "₩300,000", qualifier: "총액" } }, 3)).toBe(250_000);
  });
});

const flightQ: FlightQuery = { origin: "ICN", dest: "NRT", departDate: "2027-01-20", returnDate: "2027-01-23", adults: 6 };

describe("네이버 항공권 파서", () => {
  it("항공권과 관계없는 응답에서는 결과가 없다 (실제 응답)", () => {
    expect(parseNaver(fx("naver-nonflight.json"), flightQ, "")).toEqual([]);
  });

  it("searchFlights 스트림을 왕복 항공권으로 바꾼다 (실제 응답 일부, 2026-12 수집)", () => {
    const text = fs.readFileSync(path.join(__dirname, "fixtures", "naver-stream.txt"), "utf8");
    const bodies = parseJsonOrSse(text);
    expect(bodies).toHaveLength(1);
    const offers = parseNaver(bodies, flightQ, "u");
    expect(offers.length).toBe(6);
    const cheapest = offers.reduce((a, b) => (a.pricePerPerson <= b.pricePerPerson ? a : b));
    expect(cheapest.pricePerPerson).toBe(327_546); // status.lowestFare.a01과 같음
    expect(cheapest.totalPrice).toBe(327_546 * 6);
    for (const o of offers) {
      expect(o.outbound.from).toBe("ICN");
      expect(o.outbound.depart.startsWith("2027-01-20T")).toBe(true);
      expect(o.inbound.depart.startsWith("2027-01-23T")).toBe(true);
      expect(o.airline).not.toMatch(/^[A-Z0-9]{2}$/); // 코드가 아니라 한글 항공사명
    }
  });

  it("카드 조건 운임(A01/Bxx)보다 일반 성인 운임(A01)을 우선한다", () => {
    const leg = (id: string, seq: number, d: string) => ({
      itineraryId: id,
      sequence: seq,
      segments: [{ departure: { airportCode: "A", date: d, time: "0900" }, arrival: { airportCode: "B", date: d, time: "1100" }, marketingCarrier: { airlineCode: "KE", flightNumber: "1" } }],
    });
    const body = {
      status: { airlinesCodeMap: { KE: "대한항공" } },
      itineraries: [leg("O", 1, "20270120"), leg("R", 2, "20270123")],
      fareMappings: [{ itineraryIds: "O-R", fares: [{ fareType: "A01/B05", adult: { totalFare: 200000 } }, { fareType: "A01", adult: { totalFare: 250000 } }] }],
    };
    const [o] = parseNaver([body], flightQ, "u");
    expect(o.pricePerPerson).toBe(250_000);
    expect(o.airline).toBe("대한항공");
    expect(o.outbound.durationMin).toBeUndefined();
  });

  it("SSE 파싱", () => {
    expect(parseJsonOrSse('data: {"a":1}\n\ndata: {"b":2}\n')).toEqual([{ a: 1 }, { b: 2 }]);
    expect(parseJsonOrSse('{"a":1}')).toEqual([{ a: 1 }]);
  });
});

describe("스카이스캐너 파서", () => {
  it("itinerary(legs 2개 + price)를 왕복 항공권으로 바꾼다 (price는 검색 인원 전체 총액)", () => {
    const body = {
      itineraries: {
        results: [
          {
            id: "x",
            price: { raw: 312000.4, formatted: "₩312,000" },
            legs: [
              { origin: { displayCode: "ICN" }, destination: { displayCode: "NRT" }, departure: "2027-01-20T08:10:00", arrival: "2027-01-20T10:40:00", stopCount: 0, durationInMinutes: 150, carriers: { marketing: [{ name: "아시아나항공" }] } },
              { origin: { displayCode: "NRT" }, destination: { displayCode: "ICN" }, departure: "2027-01-23T18:00:00", arrival: "2027-01-23T20:40:00", stopCount: 1, carriers: { marketing: [{ name: "아시아나항공" }] } },
            ],
          },
        ],
      },
    };
    const [o] = parseSkyscanner([body], flightQ, "u");
    expect(o.airline).toBe("아시아나항공");
    expect(o.totalPrice).toBe(312_000);
    expect(o.pricePerPerson).toBe(Math.round(312_000 / flightQ.adults));
    expect(o.inbound.stops).toBe(1);
    expect(o.outbound.depart).toBe("2027-01-20T08:10");
  });
});
