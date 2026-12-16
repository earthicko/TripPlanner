"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatMoney, type CostSummary } from "@/lib/cost";
import { describeRooms, parseRooms } from "@/lib/rooms";
import type { Plan } from "@/lib/types";
import { Badge, Button, Empty } from "./ui";

type Row = Plan & { cost: CostSummary };

export default function PlanList() {
  const router = useRouter();
  const [plans, setPlans] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = () =>
    fetch("/api/plans")
      .then((r) => r.json())
      .then((j) => setPlans(j.plans))
      .catch((e) => setError(String(e)));

  useEffect(() => {
    void load();
  }, []);

  async function create() {
    setCreating(true);
    try {
      const r = await fetch("/api/plans", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const j = await r.json();
      router.push(`/plans/${j.plan.id}`);
    } catch (e) {
      setError(String(e));
      setCreating(false);
    }
  }

  async function remove(p: Row) {
    if (!confirm(`"${p.name}" 계획을 삭제할까요? 검색 결과도 함께 삭제되며 되돌릴 수 없습니다.`)) return;
    const r = await fetch(`/api/plans/${p.id}`, { method: "DELETE" });
    if (r.ok) setPlans((ps) => ps?.filter((x) => x.id !== p.id) ?? null);
    else setError("삭제하지 못했습니다.");
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">내 여행 계획</h1>
          <p className="mt-1 text-sm text-slate-500">계획을 만들고, 다시 열어 고치거나 삭제할 수 있습니다. 모든 내용은 이 컴퓨터의 로컬 DB에 저장됩니다.</p>
        </div>
        <Button variant="primary" onClick={create} disabled={creating}>
          + 새 여행 계획
        </Button>
      </div>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {plans === null ? (
        <p className="text-sm text-slate-500">불러오는 중…</p>
      ) : plans.length === 0 ? (
        <Empty>아직 여행 계획이 없습니다. “새 여행 계획”을 눌러 시작하세요.</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {plans.map((p) => {
            const rooms = parseRooms(p.rooms);
            return (
              <li key={p.id} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:shadow-md">
                <Link href={`/plans/${p.id}`} className="flex-1">
                  <h2 className="truncate text-lg font-semibold">{p.name}</h2>
                  <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                    <dt className="text-slate-500">구간</dt>
                    <dd>{p.originIata || "?"} → {p.destIata || "?"}</dd>
                    <dt className="text-slate-500">일정</dt>
                    <dd>{p.departDate && p.returnDate ? `${p.departDate} ~ ${p.returnDate}` : "미정"}</dd>
                    <dt className="text-slate-500">인원</dt>
                    <dd className="truncate">{rooms.ok ? describeRooms(rooms.groups) : "미정"}</dd>
                    <dt className="text-slate-500">1인당</dt>
                    <dd className="font-semibold text-brand-600">
                      {p.cost.total ? formatMoney(p.cost.perPersonRounded, p.cost.currency) : "-"}
                    </dd>
                  </dl>
                  <div className="mt-3 flex gap-1.5">
                    <Badge tone={p.selectedFlight ? "green" : "gray"}>항공 {p.selectedFlight ? "선택됨" : "미선택"}</Badge>
                    <Badge tone={p.selectedStay ? "green" : "gray"}>숙소 {p.selectedStay ? "선택됨" : "미선택"}</Badge>
                  </div>
                </Link>
                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  <span className="text-xs text-slate-400">수정 {new Date(p.updatedAt).toLocaleString("ko-KR")}</span>
                  <div className="flex gap-2">
                    <Link href={`/plans/${p.id}`} className="inline-flex h-8 items-center rounded-lg border border-slate-300 px-3 text-xs font-medium hover:bg-slate-50">
                      열기
                    </Link>
                    <Button size="sm" variant="danger" onClick={() => remove(p)}>
                      삭제
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
