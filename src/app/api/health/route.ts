import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 확장 프로그램 옵션 화면의 "연결 테스트"용 */
export async function GET() {
  return NextResponse.json({ ok: true, app: "TripPlanner" });
}
