import { planPatchSchema, updatePlan } from "@/lib/plans";
import { withLog } from "@/lib/apiLog";

export const runtime = "nodejs";

/** 페이지를 닫을 때 navigator.sendBeacon(POST)으로 보내는 마지막 변경 저장 */
async function handlePOST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const parsed = planPatchSchema.safeParse(await req.json().catch(() => null));
  if (parsed.success) updatePlan((await params).id, parsed.data);
  return new Response(null, { status: 204 });
}

export const POST = withLog(handlePOST);
