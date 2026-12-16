import { NextResponse } from "next/server";
import { withLog } from "@/lib/apiLog";
import { deletePlan, getPlan, planPatchSchema, updatePlan } from "@/lib/plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

async function handleGET(_req: Request, { params }: Ctx) {
  const plan = getPlan((await params).id);
  return plan ? NextResponse.json({ plan }) : NextResponse.json({ error: "계획을 찾을 수 없습니다." }, { status: 404 });
}

async function handlePATCH(req: Request, { params }: Ctx) {
  const parsed = planPatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "입력값 오류", issues: parsed.error.issues }, { status: 400 });
  }
  const plan = updatePlan((await params).id, parsed.data);
  return plan ? NextResponse.json({ plan }) : NextResponse.json({ error: "계획을 찾을 수 없습니다." }, { status: 404 });
}

async function handleDELETE(_req: Request, { params }: Ctx) {
  return deletePlan((await params).id)
    ? new NextResponse(null, { status: 204 })
    : NextResponse.json({ error: "계획을 찾을 수 없습니다." }, { status: 404 });
}

export const GET = withLog(handleGET);
export const PATCH = withLog(handlePATCH);
export const DELETE = withLog(handleDELETE);
