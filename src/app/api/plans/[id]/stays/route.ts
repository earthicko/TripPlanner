import { NextResponse } from "next/server";
import { withLog } from "@/lib/apiLog";
import { getPlan } from "@/lib/plans";
import { getStays, refreshStays } from "@/lib/search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/** 캐시된 결과를 현재 조건으로 걸러서 반환 */
async function handleGET(_req: Request, { params }: Ctx) {
  const plan = getPlan((await params).id);
  if (!plan) return NextResponse.json({ error: "계획을 찾을 수 없습니다." }, { status: 404 });
  return NextResponse.json(getStays(plan));
}

/** "갱신": 소스별 1분 제한을 지키며 다시 크롤링 */
async function handlePOST(_req: Request, { params }: Ctx) {
  const plan = getPlan((await params).id);
  if (!plan) return NextResponse.json({ error: "계획을 찾을 수 없습니다." }, { status: 404 });
  let refreshed;
  try {
    refreshed = await refreshStays(plan);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
  const allCooldown = refreshed.every((s) => s.status === "cooldown");
  const body = { ...getStays(plan), refreshed };
  if (allCooldown) {
    const retry = Math.min(...refreshed.map((s) => s.retryAfterSec ?? 60));
    return NextResponse.json(body, { status: 429, headers: { "Retry-After": String(retry) } });
  }
  return NextResponse.json(body);
}

export const GET = withLog(handleGET);
export const POST = withLog(handlePOST);
