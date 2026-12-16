"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { computeCost, formatMoney } from "@/lib/cost";
import BasicInfoForm from "./BasicInfoForm";
import FlightSearch from "./FlightSearch";
import ResultSummary from "./ResultSummary";
import StaySearch from "./StaySearch";
import { cx } from "./ui";
import { usePlan } from "./usePlan";

const TABS = [
  { key: "basic", label: "기본 입력", num: 1 },
  { key: "flight", label: "항공권", num: 2 },
  { key: "stay", label: "숙소", num: 3 },
  { key: "result", label: "결과", num: 4 },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function PlanEditor({ id }: { id: string }) {
  const { plan, loadError, saveState, saveError, update, flush, onSaved } = usePlan(id);
  const [tab, setTab] = useState<TabKey>("basic");

  // URL 해시(#flight 등)와 탭 동기화: 새로고침·뒤로 가기·링크로 들어와도 같은 탭을 연다
  useEffect(() => {
    const sync = () => {
      const h = window.location.hash.slice(1) as TabKey;
      if (TABS.some((t) => t.key === h)) setTab(h);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const go = (k: TabKey) => {
    setTab(k);
    history.replaceState(null, "", `#${k}`);
    window.scrollTo({ top: 0 });
  };

  if (loadError) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{loadError}</p>
        <Link href="/" className="text-sm text-brand-600 underline">
          목록으로
        </Link>
      </div>
    );
  }
  if (!plan) return <p className="text-sm text-slate-500">불러오는 중…</p>;

  const cost = computeCost(plan);
  const done: Record<TabKey, boolean> = {
    basic: !!(plan.departDate && plan.returnDate && plan.originIata && plan.destIata && cost.people),
    flight: !!plan.selectedFlight,
    stay: !!plan.selectedStay,
    result: !!(plan.selectedFlight && plan.selectedStay),
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/" className="text-sm text-slate-500 hover:text-slate-800" aria-label="계획 목록으로">
          ← 목록
        </Link>
        <input
          aria-label="계획 이름"
          value={plan.name}
          onChange={(e) => update({ name: e.target.value })}
          onBlur={(e) => !e.target.value.trim() && update({ name: "새 여행 계획" })}
          className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-xl font-bold outline-none hover:border-slate-200 focus:border-brand-500 sm:text-2xl"
        />
        <SaveIndicator state={saveState} error={saveError} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[220px_1fr] lg:gap-6">
        <nav aria-label="계획 단계" className="sticky top-14 z-[1000] -mx-4 border-b border-slate-200 bg-slate-50/95 px-4 backdrop-blur lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:px-0">
          <ol className="flex gap-1 overflow-x-auto py-2 lg:flex-col lg:py-0">
            {TABS.map((t) => (
              <li key={t.key} className="shrink-0">
                <button
                  onClick={() => go(t.key)}
                  aria-current={tab === t.key ? "step" : undefined}
                  className={cx(
                    "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium transition",
                    tab === t.key ? "bg-brand-500 text-white" : "text-slate-600 hover:bg-white",
                  )}
                >
                  <span
                    className={cx(
                      "grid h-5 w-5 place-items-center rounded-full text-[11px]",
                      tab === t.key ? "bg-white/25" : done[t.key] ? "bg-emerald-500 text-white" : "bg-slate-200",
                    )}
                  >
                    {done[t.key] && tab !== t.key ? "✓" : t.num}
                  </span>
                  {t.label}
                </button>
              </li>
            ))}
          </ol>
          <div className="mt-4 hidden rounded-xl border border-slate-200 bg-white p-3 text-sm lg:block">
            <p className="text-xs text-slate-500">1인당 예상 부담액</p>
            <p className="mt-1 text-lg font-bold text-brand-600">{cost.total ? formatMoney(cost.perPersonRounded, cost.currency) : "-"}</p>
            <p className="mt-1 text-xs text-slate-500">
              총 {formatMoney(cost.total, cost.currency)} · {cost.people || "?"}명 · {cost.nights}박
            </p>
          </div>
        </nav>

        <div className="min-w-0">
          {tab === "basic" && <BasicInfoForm plan={plan} update={update} onNext={() => go("flight")} />}
          {tab === "flight" && <FlightSearch plan={plan} update={update} flush={flush} onSaved={onSaved} goBasic={() => go("basic")} />}
          {tab === "stay" && <StaySearch plan={plan} update={update} flush={flush} onSaved={onSaved} goBasic={() => go("basic")} />}
          {tab === "result" && <ResultSummary plan={plan} cost={cost} goTo={go} />}
        </div>
      </div>
    </div>
  );
}

function SaveIndicator({ state, error }: { state: string; error: string | null }) {
  if (state === "saving") return <span className="text-xs text-slate-500">저장 중…</span>;
  if (state === "saved") return <span className="text-xs text-emerald-600">✓ 저장됨</span>;
  if (state === "error") return <span className="max-w-xs truncate text-xs text-red-600" title={error ?? ""}>저장 실패: {error}</span>;
  return null;
}
