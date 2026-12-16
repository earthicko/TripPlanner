import { NextResponse } from "next/server";
import { withLog } from "@/lib/apiLog";
import { findAirport, searchAirports } from "@/lib/airports";

export const runtime = "nodejs";

/** ?q=도쿄 → 자동완성 목록, ?code=NRT → 공항 하나 */
async function handleGET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  if (code) {
    const a = findAirport(code);
    return a ? NextResponse.json({ airport: a }) : NextResponse.json({ error: "알 수 없는 IATA 코드" }, { status: 404 });
  }
  return NextResponse.json({ airports: searchAirports(url.searchParams.get("q") ?? "") });
}

export const GET = withLog(handleGET, { quietGet: true });
