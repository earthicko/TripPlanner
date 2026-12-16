import { describe, expect, it } from "vitest";
import { computeCost, nightsBetween, perPersonPerNight, withinBudget } from "@/lib/cost";
import { timeInRange } from "@/lib/crawl/util";
import { boundingBox, haversineKm } from "@/lib/geo";
import { parseRooms } from "@/lib/rooms";
import { filterFlights, filterStays } from "@/lib/search";
import type { FlightOffer, Plan, StayOffer } from "@/lib/types";

describe("parseRooms", () => {
  it("쉼표로 구분된 방별 인원을 파싱한다", () => {
    expect(parseRooms("6")).toEqual({ ok: true, groups: [6], total: 6 });
    expect(parseRooms("2,4")).toEqual({ ok: true, groups: [2, 4], total: 6 });
    expect(parseRooms(" 2, 2 ,2 ")).toEqual({ ok: true, groups: [2, 2, 2], total: 6 });
  });
  it("잘못된 형식을 거부한다", () => {
    for (const bad of ["", "2,,4", "a", "2,0", "-1", "2.5", ",2"]) expect(parseRooms(bad).ok).toBe(false);
  });
});

describe("geo", () => {
  it("haversine: 서울역-도쿄역 약 1,160km", () => {
    const d = haversineKm(37.5547, 126.9707, 35.6812, 139.7671);
    expect(d).toBeGreaterThan(1140);
    expect(d).toBeLessThan(1170);
  });
  it("경계 상자는 반경을 포함한다", () => {
    const bb = boundingBox(35.68, 139.76, 3);
    expect(haversineKm(35.68, 139.76, bb.ne.lat, 139.76)).toBeCloseTo(3, 1);
    expect(haversineKm(35.68, 139.76, 35.68, bb.ne.lng)).toBeCloseTo(3, 1);
  });
});

describe("1인 1박 가격 필터 (요구사항 예시)", () => {
  it('"2,4", 4인실 20만 + 2인실 10만 → 1인 5만 > 4만이므로 제외', () => {
    expect(perPersonPerNight([100_000, 200_000], 6)).toBe(50_000);
    expect(withinBudget([100_000, 200_000], 6, 40_000)).toBe(false);
    expect(withinBudget([100_000, 200_000], 6, 50_000)).toBe(true);
  });
});

describe("timeInRange", () => {
  it("일반 구간과 자정을 넘는 구간", () => {
    expect(timeInRange("08:00", "08:00", "10:00")).toBe(true);
    expect(timeInRange("10:00", "08:00", "10:00")).toBe(true);
    expect(timeInRange("10:01", "08:00", "10:00")).toBe(false);
    expect(timeInRange("23:30", "22:00", "02:00")).toBe(true);
    expect(timeInRange("01:00", "22:00", "02:00")).toBe(true);
    expect(timeInRange("12:00", "22:00", "02:00")).toBe(false);
  });
});

const basePlan: Plan = {
  id: "p",
  name: "t",
  rooms: "2,4",
  departDate: "2027-01-10",
  returnDate: "2027-01-13",
  originIata: "ICN",
  destIata: "NRT",
  outTimeFrom: "08:00",
  outTimeTo: "10:00",
  retTimeFrom: "12:00",
  retTimeTo: "20:00",
  targetLat: 35.6812,
  targetLng: 139.7671,
  maxDistanceKm: 3,
  maxPricePerPerson: 40_000,
  selectedFlight: null,
  selectedStay: null,
  createdAt: "",
  updatedAt: "",
};

function flight(id: string, out: string, ret: string, price: number): FlightOffer {
  return {
    id,
    source: "naver",
    airline: "KE",
    outbound: { from: "ICN", to: "NRT", depart: `2027-01-10T${out}`, arrive: `2027-01-10T12:00`, stops: 0 },
    inbound: { from: "NRT", to: "ICN", depart: `2027-01-13T${ret}`, arrive: `2027-01-13T20:00`, stops: 0 },
    pricePerPerson: price,
    totalPrice: price * 6,
    currency: "KRW",
    deepLink: "",
  };
}

function stay(id: string, lat: number, lng: number, roomPrices: [number, number][]): StayOffer {
  const rooms = roomPrices.map(([guests, pricePerNight]) => ({ guests, pricePerNight }));
  const perNightTotal = rooms.reduce((a, r) => a + r.pricePerNight, 0);
  return {
    id,
    source: "booking",
    name: id,
    lat,
    lng,
    distanceKm: 0,
    rooms,
    perNightTotal,
    perPersonPerNight: perNightTotal / 6,
    nights: 3,
    totalPrice: perNightTotal * 3,
    currency: "KRW",
    deepLink: "",
  };
}

describe("filterFlights", () => {
  it("출국·귀국 이륙 시간대로 거르고 가격순으로 정렬한다", () => {
    const res = filterFlights(
      [flight("a", "09:00", "15:00", 300_000), flight("b", "07:59", "15:00", 100_000), flight("c", "08:30", "21:00", 100_000), flight("d", "10:00", "12:00", 200_000)],
      basePlan,
    );
    expect(res.map((f) => f.id)).toEqual(["d", "a"]);
  });
});

describe("filterStays", () => {
  it("거리·1인 가격·수용 인원으로 거른다", () => {
    const offers = [
      stay("ok", 35.69, 139.77, [[2, 80_000], [4, 150_000]]), // 1인 38,333원, ~1km
      stay("expensive", 35.69, 139.77, [[2, 100_000], [4, 200_000]]), // 1인 50,000원 (요구사항 예시)
      stay("far", 35.75, 139.77, [[2, 50_000], [4, 50_000]]), // ~7.6km
      stay("small", 35.69, 139.77, [[2, 10_000]]), // 2명만 수용
    ];
    const { kept, excluded } = filterStays(offers, basePlan);
    expect(kept.map((s) => s.id)).toEqual(["ok"]);
    expect(excluded).toEqual({ distance: 1, price: 1, capacity: 1 });
    expect(kept[0].distanceKm).toBeGreaterThan(0.5);
    expect(kept[0].distanceKm).toBeLessThan(1.5);
  });
});

describe("computeCost", () => {
  it("항목별 금액, 1/N, 비중을 계산한다", () => {
    const c = computeCost({
      ...basePlan,
      selectedFlight: flight("f", "09:00", "15:00", 300_000),
      selectedStay: stay("s", 35.69, 139.77, [[2, 100_000], [4, 200_000]]),
    });
    expect(c.people).toBe(6);
    expect(c.nights).toBe(3);
    const [f, s] = c.items;
    expect(f.total).toBe(1_800_000);
    expect(s.total).toBe(900_000);
    expect(c.total).toBe(2_700_000);
    expect(c.perPersonExact).toBe(450_000);
    expect(f.perPerson).toBe(300_000);
    expect(s.perPerson).toBe(150_000);
    expect(f.share + s.share).toBeCloseTo(100);
    expect(f.share).toBeCloseTo(66.667, 2);
    expect(c.roundingSurplus).toBe(0);
  });

  it("나누어 떨어지지 않으면 원 단위 올림하고 차액을 계산한다", () => {
    const c = computeCost({ ...basePlan, rooms: "3", selectedFlight: flight("f", "09:00", "15:00", 100_001), selectedStay: null });
    // 항공 100,001 × 3 = 300,003 → 1인 100,001 (정확)
    expect(c.perPersonRounded).toBe(100_001);
    const c2 = computeCost({ ...basePlan, rooms: "3", selectedFlight: null, selectedStay: { ...stay("s", 0, 0, [[3, 100_000]]), nights: 3 } });
    // 숙소 100,000 × 3박 = 300,000 → 1인 100,000
    expect(c2.perPersonRounded).toBe(100_000);
    const c3 = computeCost({ ...basePlan, rooms: "3", returnDate: "2027-01-11", selectedFlight: null, selectedStay: stay("s", 0, 0, [[3, 100_000]]) });
    // 1박 100,000 / 3명 = 33,333.33 → 33,334, 차액 2원
    expect(c3.perPersonRounded).toBe(33_334);
    expect(c3.roundingSurplus).toBe(2);
    expect(c3.items[1].warnings.length).toBe(1); // 박 수 변경 경고
  });

  it("nightsBetween", () => {
    expect(nightsBetween("2027-01-10", "2027-01-13")).toBe(3);
    expect(nightsBetween(null, "2027-01-13")).toBe(0);
  });
});
