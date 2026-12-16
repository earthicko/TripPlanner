import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "./db";
import type { CrawlSource } from "./types";

/** 소스(사이트)별 크롤링 최소 간격. 모든 계획에 공통으로 적용한다 */
export const COOLDOWN_MS = 60_000;
/** 이보다 오래 'running'인 기록은 비정상 종료로 보고 무시 */
const STALE_RUN_MS = 5 * 60_000;

export type StartResult = { ok: true; runId: number } | { ok: false; retryAfterSec: number };

/**
 * 1분 제한을 확인하고 실행 기록을 남긴다.
 * better-sqlite3는 동기식이므로 트랜잭션 안에서 확인과 기록이 원자적으로 처리된다.
 */
export function tryStartRun(source: CrawlSource, planId: string, now = Date.now()): StartResult {
  const db = getDb();
  return db.transaction((tx) => {
    const last = tx
      .select()
      .from(schema.crawlRuns)
      .where(eq(schema.crawlRuns.source, source))
      .orderBy(desc(schema.crawlRuns.startedAt))
      .limit(1)
      .get();
    if (last) {
      const elapsed = now - last.startedAt;
      const stillRunning = last.status === "running" && elapsed < STALE_RUN_MS;
      if (stillRunning || elapsed < COOLDOWN_MS) {
        const left = Math.ceil((COOLDOWN_MS - elapsed) / 1000);
        return { ok: false as const, retryAfterSec: Math.max(stillRunning ? 10 : 1, left) };
      }
    }
    const res = tx
      .insert(schema.crawlRuns)
      .values({ source, planId, startedAt: now, status: "running" })
      .run();
    return { ok: true as const, runId: Number(res.lastInsertRowid) };
  });
}

export function finishRun(
  runId: number,
  r: { status: "ok" | "error" | "blocked"; message?: string; count?: number; manualUrl?: string },
) {
  getDb()
    .update(schema.crawlRuns)
    .set({ status: r.status, message: r.message ?? null, count: r.count ?? null, manualUrl: r.manualUrl ?? null })
    .where(eq(schema.crawlRuns.id, runId))
    .run();
}

export function lastRunFor(source: CrawlSource, planId: string) {
  return getDb()
    .select()
    .from(schema.crawlRuns)
    .where(and(eq(schema.crawlRuns.source, source), eq(schema.crawlRuns.planId, planId)))
    .orderBy(desc(schema.crawlRuns.startedAt))
    .limit(1)
    .get();
}

/** 다음 실행까지 남은 초 (0이면 지금 실행 가능) */
export function cooldownRemainingSec(source: CrawlSource, now = Date.now()): number {
  const last = getDb()
    .select()
    .from(schema.crawlRuns)
    .where(eq(schema.crawlRuns.source, source))
    .orderBy(desc(schema.crawlRuns.startedAt))
    .limit(1)
    .get();
  if (!last) return 0;
  const left = COOLDOWN_MS - (now - last.startedAt);
  return left > 0 ? Math.ceil(left / 1000) : 0;
}
