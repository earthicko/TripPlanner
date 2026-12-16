import { NextResponse } from "next/server";
import { withLog } from "@/lib/apiLog";
import { computeCost } from "@/lib/cost";
import { createPlan, listPlans } from "@/lib/plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handleGET() {
  const plans = listPlans().map((p) => ({ ...p, cost: computeCost(p) }));
  return NextResponse.json({ plans });
}

async function handlePOST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { name?: string };
  return NextResponse.json({ plan: createPlan(body.name) }, { status: 201 });
}

export const GET = withLog(handleGET);
export const POST = withLog(handlePOST);
