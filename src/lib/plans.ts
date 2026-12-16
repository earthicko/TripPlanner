import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "./db";
import { log } from "./log";
import type { FlightOffer, Plan, StayOffer } from "./types";

type Row = typeof schema.plans.$inferSelect;

function parseJson<T>(s: string | null): T | null {
  if (!s) return null;
  try {
    return JSON.parse(s) as T;
  } catch {
    return null;
  }
}

export function rowToPlan(r: Row): Plan {
  return {
    ...r,
    selectedFlight: parseJson<FlightOffer>(r.selectedFlight),
    selectedStay: parseJson<StayOffer>(r.selectedStay),
  };
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:mm 형식");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD 형식");
const iata = z
  .string()
  .transform((s) => s.trim().toUpperCase())
  .refine((s) => s === "" || /^[A-Z]{3}$/.test(s), "IATA 코드는 영문 3자리");

/** PATCH 허용 필드. rooms는 형식이 틀려도 입력 중 상태로 저장할 수 있게 문자열 그대로 받는다 */
export const planPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    rooms: z.string().max(50),
    departDate: date.nullable(),
    returnDate: date.nullable(),
    originIata: iata,
    destIata: iata,
    outTimeFrom: time,
    outTimeTo: time,
    retTimeFrom: time,
    retTimeTo: time,
    targetLat: z.number().min(-90).max(90).nullable(),
    targetLng: z.number().min(-180).max(180).nullable(),
    maxDistanceKm: z.number().positive().max(100),
    maxPricePerPerson: z.number().int().nonnegative().max(100_000_000),
    selectedFlight: z.any().nullable(),
    selectedStay: z.any().nullable(),
  })
  .partial()
  .strict();

export type PlanPatch = z.infer<typeof planPatchSchema>;

export function listPlans(): Plan[] {
  return getDb().select().from(schema.plans).orderBy(desc(schema.plans.updatedAt)).all().map(rowToPlan);
}

export function getPlan(id: string): Plan | null {
  const r = getDb().select().from(schema.plans).where(eq(schema.plans.id, id)).get();
  return r ? rowToPlan(r) : null;
}

export function createPlan(name?: string): Plan {
  const now = new Date().toISOString();
  const id = randomUUID();
  getDb()
    .insert(schema.plans)
    .values({ id, name: name?.trim() || "새 여행 계획", createdAt: now, updatedAt: now })
    .run();
  const plan = getPlan(id)!;
  log.info("plan", "계획 생성", { id, name: plan.name });
  return plan;
}

export function updatePlan(id: string, patch: PlanPatch): Plan | null {
  const { selectedFlight, selectedStay, ...rest } = patch;
  const values: Partial<Row> = { ...rest, updatedAt: new Date().toISOString() };
  if (selectedFlight !== undefined) values.selectedFlight = selectedFlight ? JSON.stringify(selectedFlight) : null;
  if (selectedStay !== undefined) values.selectedStay = selectedStay ? JSON.stringify(selectedStay) : null;
  const res = getDb().update(schema.plans).set(values).where(eq(schema.plans.id, id)).run();
  if (!res.changes) return null;
  const plan = getPlan(id)!;
  // 자동 저장이 잦으므로 값 대신 바뀐 필드 이름만 남긴다
  log.info("plan", "계획 수정", { name: plan.name, fields: Object.keys(patch).join(",") });
  return plan;
}

export function deletePlan(id: string): boolean {
  const db = getDb();
  const name = getPlan(id)?.name;
  const ok = db.transaction((tx) => {
    tx.delete(schema.flightOffers).where(eq(schema.flightOffers.planId, id)).run();
    tx.delete(schema.stayOffers).where(eq(schema.stayOffers.planId, id)).run();
    tx.delete(schema.importSessions).where(eq(schema.importSessions.planId, id)).run();
    return tx.delete(schema.plans).where(eq(schema.plans.id, id)).run().changes > 0;
  });
  if (ok) log.info("plan", "계획 삭제", { id, name });
  return ok;
}
