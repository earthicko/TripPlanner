"use client";

import { formatMoney, type CostSummary } from "@/lib/cost";
import { describeRooms, parseRooms } from "@/lib/rooms";
import type { Plan } from "@/lib/types";
import { SourceBadge } from "./SourcePanel";
import { Card, Empty } from "./ui";

const COLORS: Record<string, string> = { flight: "#2f6fed", stay: "#f59e0b" };

type Props = { plan: Plan; cost: CostSummary; goTo: (k: "basic" | "flight" | "stay") => void };

const pct = (n: number) => `${n.toFixed(1)}%`;

export default function ResultSummary({ plan, cost, goTo }: Props) {
  const rooms = parseRooms(plan.rooms);
  const money = (n: number) => formatMoney(n, cost.currency);
  const days = cost.nights + 1;
  const missing = cost.items.filter((i) => !i.selected);
  const warnings = cost.items.flatMap((i) => i.warnings);

  if (!cost.people) {
    return (
      <Empty>
        인원 설정이 올바르지 않습니다.{" "}
        <button className="underline" onClick={() => goTo("basic")}>
          기본 입력으로 이동
        </button>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {missing.length > 0 && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          {missing.map((m) => m.label).join(", ")}을(를) 아직 선택하지 않았습니다. 선택한 항목만 합산합니다.{" "}
          {missing.map((m) => (
            <button key={m.key} className="mr-2 underline" onClick={() => goTo(m.key)}>
              {m.label} 선택하기
            </button>
          ))}
        </p>
      )}
      {warnings.map((w, i) => (
        <p key={i} className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          ⚠ {w}
        </p>
      ))}

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="총 합계" value={money(cost.total)} sub={`${cost.people}명 · ${cost.nights}박 ${days}일`} />
        <Stat label="1인당 부담 (1/N)" value={money(cost.perPersonRounded)} sub={cost.roundingSurplus ? `원 단위 올림 (정확히 ${cost.perPersonExact.toLocaleString("ko-KR", { maximumFractionDigits: 2 })}원)` : "나누어 떨어짐"} highlight />
        <Stat label="1인 1일 평균" value={money(cost.perPersonExact / days)} sub={`${days}일 기준`} />
      </div>

      <Card title="1인당 부담액 구성">
        {cost.total > 0 ? (
          <>
            <div className="flex h-8 w-full overflow-hidden rounded-lg" role="img" aria-label={cost.items.map((i) => `${i.label} ${pct(i.share)}`).join(", ")}>
              {cost.items
                .filter((i) => i.total > 0)
                .map((i) => (
                  <div key={i.key} style={{ width: `${i.share}%`, background: COLORS[i.key] }} className="grid place-items-center text-xs font-medium text-white">
                    {i.share >= 12 ? `${i.label} ${pct(i.share)}` : ""}
                  </div>
                ))}
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="py-2 font-medium">항목</th>
                    <th className="num py-2 font-medium">1인 부담액</th>
                    <th className="num py-2 font-medium">1인 1박/1일 환산</th>
                    <th className="num py-2 font-medium">비중</th>
                  </tr>
                </thead>
                <tbody>
                  {cost.items.map((i) => (
                    <tr key={i.key} className="border-b border-slate-100">
                      <td className="py-2">
                        <span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm" style={{ background: COLORS[i.key] }} />
                        {i.label}
                        {!i.selected && <span className="ml-1 text-xs text-slate-400">(미선택)</span>}
                      </td>
                      <td className="num py-2">{money(i.perPerson)}</td>
                      <td className="num py-2 text-slate-500">
                        {i.key === "stay" && cost.nights ? `${money(i.perPerson / cost.nights)} /박` : `${money(i.perPerson / days)} /일`}
                      </td>
                      <td className="num py-2">{pct(i.share)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-semibold">
                    <td className="py-2">합계</td>
                    <td className="num py-2">{money(cost.perPersonExact)}</td>
                    <td className="num py-2 text-slate-500">{money(cost.perPersonExact / days)} /일</td>
                    <td className="num py-2">100%</td>
                  </tr>
                  {cost.roundingSurplus > 0 && (
                    <tr className="text-xs text-slate-500">
                      <td className="py-1" colSpan={4}>
                        실제 정산은 1인 {money(cost.perPersonRounded)}씩 걷으면 {money(cost.roundingSurplus)}이 남습니다(원 단위 올림).
                      </td>
                    </tr>
                  )}
                </tfoot>
              </table>
            </div>
          </>
        ) : (
          <Empty>선택한 항목이 없습니다.</Empty>
        )}
      </Card>

      <Card title="항목별 금액">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2 font-medium">항목</th>
                <th className="py-2 font-medium">상세</th>
                <th className="num py-2 font-medium">금액</th>
                <th className="num py-2 font-medium">1인 부담</th>
              </tr>
            </thead>
            <tbody>
              {cost.items.map((i) => (
                <ItemRows key={i.key} item={i} money={money} plan={plan} />
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300 font-semibold">
                <td className="py-2" colSpan={2}>
                  총 합계
                </td>
                <td className="num py-2">{money(cost.total)}</td>
                <td className="num py-2">{money(cost.perPersonExact)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      <Card title="여행 개요">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-slate-500">인원</dt>
          <dd>{rooms.ok ? describeRooms(rooms.groups) : plan.rooms}</dd>
          <dt className="text-slate-500">일정</dt>
          <dd>
            {plan.departDate} ~ {plan.returnDate} ({cost.nights}박 {days}일)
          </dd>
          <dt className="text-slate-500">구간</dt>
          <dd>
            {plan.originIata} ⇄ {plan.destIata}
          </dd>
          {plan.selectedFlight && (
            <>
              <dt className="text-slate-500">항공</dt>
              <dd className="flex flex-wrap items-center gap-1.5">
                <SourceBadge source={plan.selectedFlight.source} />
                {plan.selectedFlight.airline} · 가는 편 {plan.selectedFlight.outbound.depart.replace("T", " ")} · 오는 편 {plan.selectedFlight.inbound.depart.replace("T", " ")}
              </dd>
            </>
          )}
          {plan.selectedStay && (
            <>
              <dt className="text-slate-500">숙소</dt>
              <dd className="flex flex-wrap items-center gap-1.5">
                <SourceBadge source={plan.selectedStay.source} />
                <a className="underline" href={plan.selectedStay.deepLink} target="_blank" rel="noreferrer">
                  {plan.selectedStay.name}
                </a>
              </dd>
            </>
          )}
        </dl>
        <p className="mt-4 text-xs text-slate-500">
          가격은 크롤링한 시점의 표시 가격입니다. 세금·수수료가 빠져 있거나 실제 결제 금액과 다를 수 있으니 예약 전에 원본 사이트에서 꼭 확인하세요. 환율 변환은 하지 않습니다.
        </p>
      </Card>
    </div>
  );
}

function Stat({ label, value, sub, highlight }: { label: string; value: string; sub?: string; highlight?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 ${highlight ? "border-brand-500 bg-brand-50" : "border-slate-200 bg-white"}`}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${highlight ? "text-brand-700" : ""}`}>{value}</p>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

function ItemRows({ item, money, plan }: { item: CostSummary["items"][number]; money: (n: number) => string; plan: Plan }) {
  if (!item.selected) {
    return (
      <tr className="border-b border-slate-100 text-slate-400">
        <td className="py-2 font-medium">{item.label}</td>
        <td className="py-2">미선택</td>
        <td className="num py-2">-</td>
        <td className="num py-2">-</td>
      </tr>
    );
  }
  const people = item.perPerson ? Math.round(item.total / item.perPerson) : 0;
  const lines =
    item.key === "flight" && plan.selectedFlight
      ? [{ label: `1인 왕복 (${plan.selectedFlight.airline})`, amount: plan.selectedFlight.pricePerPerson }]
      : item.key === "stay" && plan.selectedStay
        ? plan.selectedStay.rooms.map((r) => ({ label: `${r.roomName ?? `${r.guests}인 방`} · 1박`, amount: r.pricePerNight }))
        : [];
  return (
    <>
      <tr className="border-b border-slate-100">
        <td className="py-2 align-top font-medium" rowSpan={lines.length + 1}>
          {item.label}
        </td>
        <td className="py-2 text-slate-600">{item.key === "flight" ? `1인 가격 × ${people}명` : `1박 합계 × 박 수`}</td>
        <td className="num py-2 font-medium">{money(item.total)}</td>
        <td className="num py-2 font-medium">{money(item.perPerson)}</td>
      </tr>
      {lines.map((l, i) => (
        <tr key={i} className="border-b border-slate-100 text-xs text-slate-500">
          <td className="py-1.5 pl-3">└ {l.label}</td>
          <td className="num py-1.5">{money(l.amount)}</td>
          <td className="num py-1.5" />
        </tr>
      ))}
    </>
  );
}
