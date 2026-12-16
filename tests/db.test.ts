import { describe, expect, it } from "vitest";
import { createPlan, deletePlan, getPlan, listPlans, planPatchSchema, updatePlan } from "@/lib/plans";
import { COOLDOWN_MS, cooldownRemainingSec, finishRun, tryStartRun } from "@/lib/rateLimit";

// vitest.config.ts에서 TRIP_DB=:memory:

describe("plans CRUD", () => {
  it("생성·수정·조회·삭제", () => {
    const p = createPlan("도쿄");
    expect(getPlan(p.id)?.name).toBe("도쿄");
    const patch = planPatchSchema.parse({ rooms: "2,4", originIata: "icn", destIata: "nrt", departDate: "2027-01-10" });
    const u = updatePlan(p.id, patch)!;
    expect(u.originIata).toBe("ICN");
    expect(u.destIata).toBe("NRT");
    expect(u.rooms).toBe("2,4");
    updatePlan(p.id, { selectedFlight: { id: "x", pricePerPerson: 1 } });
    expect(getPlan(p.id)?.selectedFlight).toMatchObject({ id: "x" });
    expect(listPlans().some((x) => x.id === p.id)).toBe(true);
    expect(deletePlan(p.id)).toBe(true);
    expect(getPlan(p.id)).toBeNull();
  });

  it("잘못된 입력 거부", () => {
    expect(planPatchSchema.safeParse({ originIata: "IC" }).success).toBe(false);
    expect(planPatchSchema.safeParse({ outTimeFrom: "25:00" }).success).toBe(false);
    expect(planPatchSchema.safeParse({ unknown: 1 }).success).toBe(false);
  });
});

describe("rate limit (소스별 1분에 한 번)", () => {
  it("60초 안의 재실행을 거부하고, 다른 소스는 허용한다", () => {
    const t0 = 1_000_000;
    const a = tryStartRun("booking", "p1", t0);
    expect(a.ok).toBe(true);
    if (a.ok) finishRun(a.runId, { status: "ok", count: 3 });
    // 다른 계획이라도 같은 사이트면 제한
    const b = tryStartRun("booking", "p2", t0 + 30_000);
    expect(b).toEqual({ ok: false, retryAfterSec: 30 });
    expect(tryStartRun("airbnb", "p1", t0 + 1000).ok).toBe(true);
    expect(tryStartRun("booking", "p1", t0 + COOLDOWN_MS).ok).toBe(true);
  });

  it("실행 중인 기록이 있으면 60초가 지나도 거부한다", () => {
    const t0 = 5_000_000;
    expect(tryStartRun("booking", "p", t0).ok).toBe(true);
    const r = tryStartRun("booking", "p", t0 + 90_000);
    expect(r.ok).toBe(false);
  });

  it("cooldownRemainingSec", () => {
    const t0 = Date.now();
    const r = tryStartRun("airbnb", "p", t0);
    expect(r.ok).toBe(true);
    expect(cooldownRemainingSec("airbnb", t0 + 10_000)).toBe(50);
  });
});
