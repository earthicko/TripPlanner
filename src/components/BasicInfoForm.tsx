"use client";

import { format, parseISO } from "date-fns";
import { useEffect, useState } from "react";
import { DayPicker, type DateRange } from "react-day-picker";
import { ko } from "react-day-picker/locale";
import "react-day-picker/style.css";
import { nightsBetween } from "@/lib/cost";
import { describeRooms, parseRooms } from "@/lib/rooms";
import type { Plan } from "@/lib/types";
import AirportInput from "./AirportInput";
import { Button, Card, Field, inputCls } from "./ui";

type Props = { plan: Plan; update: (p: Partial<Plan>) => void; onNext: () => void };

export default function BasicInfoForm({ plan, update, onNext }: Props) {
  const rooms = parseRooms(plan.rooms);
  const nights = nightsBetween(plan.departDate, plan.returnDate);
  const [months, setMonths] = useState(1);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const set = () => setMonths(mq.matches ? 2 : 1);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, []);

  const range: DateRange | undefined = plan.departDate
    ? { from: parseISO(plan.departDate), to: plan.returnDate ? parseISO(plan.returnDate) : undefined }
    : undefined;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return (
    <div className="flex flex-col gap-4">
      <Card title="1-1. 인원 수">
        <Field
          label="방별 인원 (쉼표로 구분)"
          htmlFor="rooms"
          error={rooms.ok ? null : rooms.error}
          hint={rooms.ok ? describeRooms(rooms.groups) : undefined}
        >
          <input
            id="rooms"
            className={inputCls + " max-w-xs"}
            inputMode="numeric"
            placeholder="예: 6 / 2,4 / 2,2,2"
            value={plan.rooms}
            onChange={(e) => update({ rooms: e.target.value.replace(/[^\d,\s]/g, "") })}
          />
        </Field>
        <p className="mt-3 text-xs text-slate-500">
          같은 방에서 묵을 인원을 하나의 숫자로 적습니다. “2,4”는 총 6명이 2인실 1개와 4인실 1개에 나눠 묵는다는 뜻입니다.
        </p>
        {rooms.ok && (
          <div className="mt-3 flex flex-wrap gap-2" aria-hidden>
            {rooms.groups.map((g, i) => (
              <div key={i} className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs">
                <span className="font-medium">방 {i + 1}</span>
                <span className="text-slate-500">{"👤".repeat(Math.min(g, 8))}{g > 8 ? `+${g - 8}` : ""}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="1-2. 일정">
        <div className="flex flex-col gap-4 md:flex-row md:items-start">
          <div className="overflow-x-auto md:shrink-0">
            <DayPicker
              mode="range"
              locale={ko}
              numberOfMonths={months}
              selected={range}
              defaultMonth={range?.from ?? today}
              disabled={{ before: today }}
              excludeDisabled
              onSelect={(r) =>
                update({
                  departDate: r?.from ? format(r.from, "yyyy-MM-dd") : null,
                  returnDate: r?.to && r.from && r.to.getTime() !== r.from.getTime() ? format(r.to, "yyyy-MM-dd") : null,
                })
              }
            />
          </div>
          <dl className="grid min-w-44 grid-cols-[auto_1fr] gap-x-3 gap-y-2 rounded-xl bg-slate-50 p-4 text-sm">
            <dt className="text-slate-500">출국일</dt>
            <dd className="font-medium">{plan.departDate ?? "선택 안 함"}</dd>
            <dt className="text-slate-500">귀국일</dt>
            <dd className="font-medium">{plan.returnDate ?? "선택 안 함"}</dd>
            <dt className="text-slate-500">숙박</dt>
            <dd className="font-medium">{nights ? `${nights}박 ${nights + 1}일` : "-"}</dd>
            <dd className="col-span-2 mt-1">
              <Button size="sm" variant="ghost" onClick={() => update({ departDate: null, returnDate: null })}>
                일정 초기화
              </Button>
            </dd>
          </dl>
        </div>
        <p className="mt-2 text-xs text-slate-500">달력에서 출국일을 누른 다음 귀국일을 누르세요.</p>
      </Card>

      <Card title="1-3. 목표 공항">
        <div className="grid gap-4 sm:grid-cols-[1fr_auto_1fr] sm:items-start">
          <AirportInput label="출발 공항" value={plan.originIata} onChange={(c) => update({ originIata: c })} />
          <button
            type="button"
            className="mx-auto mt-0 grid h-9 w-9 place-items-center rounded-full border border-slate-300 bg-white text-slate-500 hover:bg-slate-50 sm:mt-7"
            aria-label="출발·도착 공항 바꾸기"
            title="출발·도착 바꾸기"
            onClick={() => update({ originIata: plan.destIata, destIata: plan.originIata })}
          >
            ⇄
          </button>
          <AirportInput label="도착 공항" value={plan.destIata} onChange={(c) => update({ destIata: c })} />
        </div>
      </Card>

      <div className="flex justify-end">
        <Button variant="primary" onClick={onNext}>
          다음: 항공권 탐색 →
        </Button>
      </div>
    </div>
  );
}
