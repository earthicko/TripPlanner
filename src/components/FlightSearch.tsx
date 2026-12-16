"use client";

import { useEffect, useMemo, useState } from "react";
import { formatMoney } from "@/lib/cost";
import { parseRooms } from "@/lib/rooms";
import type { FlightLeg, FlightOffer, Plan } from "@/lib/types";
import FlightImportPanel from "./FlightImportPanel";
import { SourceBadge } from "./SourcePanel";
import { Button, Card, cx, Empty, inputCls } from "./ui";
import { useOffers, type OffersResponse } from "./useOffers";

type Props = {
  plan: Plan;
  update: (p: Partial<Plan>, o?: { immediate?: boolean }) => void;
  flush: () => Promise<void>;
  onSaved: (f: () => void) => () => void;
  goBasic: () => void;
};

type Resp = OffersResponse<FlightOffer> & { excludedCount: number };

const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`).concat("23:59");

function TimeRange({ label, from, to, onChange }: { label: string; from: string; to: string; onChange: (from: string, to: string) => void }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium text-slate-700">{label}</legend>
      <div className="flex items-center gap-2">
        <select aria-label={`${label} 시작`} className={inputCls} value={from} onChange={(e) => onChange(e.target.value, to)}>
          {TIMES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <span className="text-slate-400">~</span>
        <select aria-label={`${label} 끝`} className={inputCls} value={to} onChange={(e) => onChange(from, e.target.value)}>
          {TIMES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>
      <p className="text-xs text-slate-500">{from > to ? "자정을 넘는 구간으로 처리합니다." : `${from}부터 ${to} 사이에 이륙하는 편만 표시합니다.`}</p>
    </fieldset>
  );
}

function fmtDuration(m?: number) {
  if (!m) return "";
  return `${Math.floor(m / 60)}시간 ${m % 60 ? `${m % 60}분` : ""}`.trim();
}

function LegView({ label, leg }: { label: string; leg: FlightLeg }) {
  const dayDiff = Math.round((Date.parse(leg.arrive.slice(0, 10)) - Date.parse(leg.depart.slice(0, 10))) / 86_400_000);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="w-8 shrink-0 text-xs text-slate-500">{label}</span>
      <div className="text-center">
        <div className="text-base font-semibold tabular-nums">{leg.depart.slice(11, 16)}</div>
        <div className="text-[11px] text-slate-500">{leg.from}</div>
      </div>
      <div className="flex min-w-16 flex-1 flex-col items-center text-[11px] text-slate-500">
        <span>{fmtDuration(leg.durationMin)}</span>
        <span className="my-0.5 h-px w-full bg-slate-300" />
        <span className={leg.stops ? "text-amber-700" : "text-emerald-700"}>{leg.stops ? `경유 ${leg.stops}회` : "직항"}</span>
      </div>
      <div className="text-center">
        <div className="text-base font-semibold tabular-nums">
          {leg.arrive.slice(11, 16)}
          {dayDiff > 0 && <sup className="ml-0.5 text-[10px] text-red-600">+{dayDiff}</sup>}
        </div>
        <div className="text-[11px] text-slate-500">{leg.to}</div>
      </div>
    </div>
  );
}

function FlightRow({ o, selected, onSelect, people }: { o: FlightOffer; selected: boolean; onSelect: () => void; people: number }) {
  return (
    <li>
      <label
        className={cx(
          "grid cursor-pointer gap-3 rounded-xl border p-3 transition sm:grid-cols-[auto_1fr_auto] sm:items-center",
          selected ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-slate-200 bg-white hover:border-slate-300",
        )}
      >
        <div className="flex items-center gap-2 sm:flex-col sm:items-start">
          <input type="radio" name="flight" checked={selected} onChange={onSelect} className="h-4 w-4 accent-brand-500" />
          <SourceBadge source={o.source} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <p className="truncate text-sm font-medium">{o.airline}</p>
          <LegView label="가는 편" leg={o.outbound} />
          <LegView label="오는 편" leg={o.inbound} />
          {(o.outbound.flightNos || o.inbound.flightNos) && (
            <p className="truncate text-[11px] text-slate-400">
              {o.outbound.flightNos} / {o.inbound.flightNos}
            </p>
          )}
        </div>
        <div className="flex items-end justify-between gap-3 sm:flex-col sm:items-end">
          <div className="text-right">
            <div className="text-lg font-bold text-slate-900">{formatMoney(o.pricePerPerson, o.currency)}</div>
            <div className="text-[11px] text-slate-500">1인 왕복 · {people}명 {formatMoney(o.totalPrice && Math.abs(o.totalPrice - o.pricePerPerson * people) <= people ? o.totalPrice : o.pricePerPerson * people, o.currency)}</div>
          </div>
          <a href={o.deepLink} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-xs text-brand-600 underline">
            사이트에서 보기 ↗
          </a>
        </div>
      </label>
    </li>
  );
}

export default function FlightSearch({ plan, update, flush, onSaved, goBasic }: Props) {
  const { data, reload } = useOffers<FlightOffer, Resp>(plan.id, "flights", flush, onSaved);
  const [sort, setSort] = useState<"price" | "out" | "ret">("price");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [directOnly, setDirectOnly] = useState(false);
  const rooms = parseRooms(plan.rooms);
  const people = rooms.ok ? rooms.total : 0;

  const list = useMemo(() => {
    const l = (data?.offers ?? []).filter((o) => !hidden.has(o.source) && (!directOnly || (o.outbound.stops === 0 && o.inbound.stops === 0)));
    if (sort === "out") l.sort((a, b) => a.outbound.depart.localeCompare(b.outbound.depart));
    if (sort === "ret") l.sort((a, b) => a.inbound.depart.localeCompare(b.inbound.depart));
    return l;
  }, [data, sort, hidden, directOnly]);

  // 가져오기 세션이 열려 있는 동안 확장이 보낸 결과를 자동으로 다시 불러온다
  // (결과를 기다리는 중이면 3초, 이미 받았으면 10초 간격)
  const waiting = data?.statuses.some((s) => s.active && s.status === "waiting");
  const active = data?.statuses.some((s) => s.active);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void reload(), waiting ? 3000 : 10_000);
    return () => clearInterval(t);
  }, [active, waiting, reload]);

  const sel = plan.selectedFlight;
  const selInList = !!sel && list.some((o) => o.id === sel.id);

  return (
    <div className="flex flex-col gap-4">
      <Card title="2. 항공권 탐색 조건">
        {data?.queryError && (
          <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            {data.queryError}{" "}
            <button className="underline" onClick={goBasic}>
              기본 입력으로 이동
            </button>
          </p>
        )}
        <p className="mb-4 text-sm text-slate-600">
          {plan.originIata || "?"} ⇄ {plan.destIata || "?"} · {plan.departDate ?? "?"} ~ {plan.returnDate ?? "?"} · 성인 {people || "?"}명 (왕복)
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <TimeRange
            label={`출국편 이륙 시간 (${plan.departDate ?? "출국일"})`}
            from={plan.outTimeFrom}
            to={plan.outTimeTo}
            onChange={(a, b) => update({ outTimeFrom: a, outTimeTo: b })}
          />
          <TimeRange
            label={`귀국편 이륙 시간 (${plan.returnDate ?? "귀국일"})`}
            from={plan.retTimeFrom}
            to={plan.retTimeTo}
            onChange={(a, b) => update({ retTimeFrom: a, retTimeTo: b })}
          />
        </div>
        <div className="mt-5 border-t border-slate-100 pt-4">
          <FlightImportPanel planId={plan.id} statuses={data?.statuses} disabled={!!data?.queryError} flush={flush} reload={reload} />
        </div>
      </Card>

      {sel && (
        <Card title="선택한 항공권" actions={<Button size="sm" variant="ghost" onClick={() => update({ selectedFlight: null }, { immediate: true })}>선택 해제</Button>}>
          {!selInList && <p className="mb-2 text-xs text-amber-700">현재 목록(조건/갱신 결과)에는 없는 항공권입니다. 선택 당시 정보로 저장되어 있습니다.</p>}
          <ul>
            <FlightRow o={sel} selected onSelect={() => {}} people={people} />
          </ul>
        </Card>
      )}

      <Card
        title={
          <>
            항공권 목록 <span className="text-sm font-normal text-slate-500">{list.length}건{data?.excludedCount ? ` (시간대 밖 ${data.excludedCount}건 제외)` : ""}</span>
          </>
        }
        actions={
          <>
            {(["naver", "skyscanner"] as const).map((s) => (
              <label key={s} className="flex items-center gap-1 text-xs">
                <input
                  type="checkbox"
                  className="accent-brand-500"
                  checked={!hidden.has(s)}
                  onChange={() =>
                    setHidden((h) => {
                      const n = new Set(h);
                      if (n.has(s)) n.delete(s);
                      else n.add(s);
                      return n;
                    })
                  }
                />
                <SourceBadge source={s} />
              </label>
            ))}
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" className="accent-brand-500" checked={directOnly} onChange={(e) => setDirectOnly(e.target.checked)} />
              직항만
            </label>
            <select aria-label="정렬" className="h-8 rounded-lg border border-slate-300 px-2 text-xs" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              <option value="price">가격 낮은 순</option>
              <option value="out">출국편 이륙 빠른 순</option>
              <option value="ret">귀국편 이륙 빠른 순</option>
            </select>
          </>
        }
      >
        {!data ? (
          <p className="text-sm text-slate-500">불러오는 중…</p>
        ) : list.length === 0 ? (
          <Empty>
            {data.totalCount === 0
              ? "아직 가져온 항공권이 없습니다. 위에서 “네이버 항공권에서 열기” 또는 “스카이스캐너에서 열기”를 눌러 검색하세요."
              : "조건에 맞는 항공권이 없습니다. 이륙 시간 범위를 넓혀 보세요."}
          </Empty>
        ) : (
          <ul className="flex flex-col gap-2">
            {list.map((o) => (
              <FlightRow key={o.id} o={o} people={people} selected={sel?.id === o.id} onSelect={() => update({ selectedFlight: o }, { immediate: true })} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
