import { NextResponse } from "next/server";
import { withLog } from "@/lib/apiLog";
import { importFlights } from "@/lib/flightImport";
import { log } from "@/lib/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 로컬 앱이고 확장 전용 헤더가 있어야 받으므로 넉넉하게 둔다 (네이버 응답 한 번이 수 MB)
const MAX_BYTES = 100 * 1024 * 1024;

/**
 * Firefox 확장 프로그램 전용 CORS.
 * 확장은 X-TripPlanner-Extension 헤더를 보내므로 다른 웹사이트가 이 주소로 데이터를 보내려면
 * preflight를 거쳐야 하고, 여기서는 moz-extension:// 출처만 허용한다.
 */
function cors(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  if (!origin.startsWith("moz-extension://")) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-TripPlanner-Extension",
    "Access-Control-Max-Age": "600",
  };
}

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: cors(req) });
}

export const POST = withLog(async (req: Request) => {
  const headers = cors(req);
  if (req.headers.get("x-tripplanner-extension") !== "1") {
    return NextResponse.json({ ok: false, message: "TripPlanner 확장 프로그램에서 보낸 요청이 아닙니다." }, { status: 403, headers });
  }
  const text = await req.text();
  if (text.length > MAX_BYTES) {
    return NextResponse.json({ ok: false, message: "요청이 너무 큽니다 (100MB 초과)." }, { status: 413, headers });
  }
  let input: { source?: string; pageUrl?: string; bodies?: unknown[] };
  try {
    input = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false, message: "JSON 형식 오류" }, { status: 400, headers });
  }
  log.info("import", "확장 프로그램 데이터 수신", {
    source: input.source,
    bodies: Array.isArray(input.bodies) ? input.bodies.length : 0,
    kb: Math.round(text.length / 1024),
    page: (input.pageUrl ?? "").slice(0, 120),
  });
  const res = importFlights({ source: String(input.source ?? ""), pageUrl: String(input.pageUrl ?? ""), bodies: input.bodies ?? [] });
  return NextResponse.json(res.body, { status: res.status, headers });
});
