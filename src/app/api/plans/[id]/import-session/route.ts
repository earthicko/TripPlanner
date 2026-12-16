import { NextResponse } from "next/server";
import { withLog } from "@/lib/apiLog";
import { createSession, FLIGHT_IMPORT_SOURCES, searchUrlFor } from "@/lib/flightImport";
import { getPlan } from "@/lib/plans";
import { flightQueryFor } from "@/lib/queries";
import type { FlightSource } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** "○○에서 열기": 가져오기 세션을 만들고, 열어야 할 검색 페이지 주소를 돌려준다 */
export const POST = withLog(async (req: Request, { params }: Ctx) => {
  const plan = getPlan((await params).id);
  if (!plan) return NextResponse.json({ error: "계획을 찾을 수 없습니다." }, { status: 404 });
  const { source } = (await req.json().catch(() => ({}))) as { source?: string };
  if (!FLIGHT_IMPORT_SOURCES.includes(source as FlightSource)) {
    return NextResponse.json({ error: "source는 naver 또는 skyscanner여야 합니다." }, { status: 400 });
  }
  const fq = flightQueryFor(plan);
  if (!fq.ok) return NextResponse.json({ error: fq.error }, { status: 400 });
  const session = createSession(plan.id, source as FlightSource);
  return NextResponse.json({ url: searchUrlFor(source as FlightSource, fq.q), expiresAt: new Date(session.expiresAt).toISOString() });
});
