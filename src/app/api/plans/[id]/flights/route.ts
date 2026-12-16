import { NextResponse } from "next/server";
import { withLog } from "@/lib/apiLog";
import { getPlan } from "@/lib/plans";
import { getFlights } from "@/lib/search";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** 확장 프로그램으로 가져온 결과를 현재 시간대 조건으로 걸러서 반환 */
export const GET = withLog(async (_req: Request, { params }: Ctx) => {
  const plan = getPlan((await params).id);
  if (!plan) return NextResponse.json({ error: "계획을 찾을 수 없습니다." }, { status: 404 });
  return NextResponse.json(getFlights(plan));
}, { quietGet: true });
