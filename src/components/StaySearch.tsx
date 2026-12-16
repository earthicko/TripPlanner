"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatMoney, nightsBetween } from "@/lib/cost";
import { describeRooms, parseRooms } from "@/lib/rooms";
import type { Plan, StayOffer } from "@/lib/types";
import { RefreshButton, SourceBadge, SourceStatusList } from "./SourcePanel";
import { Button, Card, cx, Empty, Field, inputCls } from "./ui";
import { useOffers, type OffersResponse } from "./useOffers";

const MapPicker = dynamic(() => import("./MapPicker"), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center rounded-xl bg-slate-100 text-sm text-slate-500">지도 불러오는 중…</div>,
});

type Props = {
  plan: Plan;
  update: (p: Partial<Plan>, o?: { immediate?: boolean }) => void;
  flush: () => Promise<void>;
  onSaved: (f: () => void) => () => void;
  goBasic: () => void;
};

type Resp = OffersResponse<StayOffer> & { excluded: { distance: number; price: number; capacity: number } };

const SEOUL: [number, number] = [37.5665, 126.978];

/** OSM Nominatim 장소 검색 (사용자가 버튼을 눌렀을 때만 1회 호출) */
async function geocode(q: string): Promise<{ name: string; lat: number; lng: number }[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=ko&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`장소 검색 실패 (HTTP ${r.status})`);
  const j = (await r.json()) as { display_name: string; lat: string; lon: string }[];
  return j.map((x) => ({ name: x.display_name, lat: Number(x.lat), lng: Number(x.lon) }));
}

function StayRow({ o, selected, hovered, onSelect, onHover }: { o: StayOffer; selected: boolean; hovered: boolean; onSelect: () => void; onHover: (h: boolean) => void }) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (hovered) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [hovered]);
  return (
    <li ref={ref} onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)}>
      <label
        className={cx(
          "flex cursor-pointer gap-3 rounded-xl border p-3 transition",
          selected ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : hovered ? "border-slate-400 bg-white" : "border-slate-200 bg-white hover:border-slate-300",
        )}
      >
        <input type="radio" name="stay" checked={selected} onChange={onSelect} className="mt-1 h-4 w-4 shrink-0 accent-brand-500" />
        {o.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={o.imageUrl} alt="" loading="lazy" className="hidden h-20 w-24 shrink-0 rounded-lg object-cover sm:block" />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <SourceBadge source={o.source} />
            {o.rating ? <span className="text-xs text-amber-700">★ {o.rating.toFixed(o.rating >= 10 ? 0 : 1)}</span> : null}
            <span className="text-xs text-slate-500">목표 지점에서 {o.distanceKm.toFixed(2)}km</span>
          </div>
          <p className="truncate text-sm font-medium" title={o.name}>
            {o.name}
          </p>
          <p className="text-[11px] text-slate-500">
            {o.rooms.map((r) => `${r.roomName ?? `${r.guests}인`} ${formatMoney(r.pricePerNight, o.currency)}`).join(" + ")}
          </p>
          <a href={o.deepLink} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="text-xs text-brand-600 underline">
            사이트에서 보기 ↗
          </a>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-base font-bold">{formatMoney(o.perPersonPerNight, o.currency)}</div>
          <div className="text-[11px] text-slate-500">1인 1박</div>
          <div className="mt-1 text-[11px] text-slate-500">1박 {formatMoney(o.perNightTotal, o.currency)}</div>
          <div className="text-[11px] text-slate-500">
            {o.nights}박 {formatMoney(o.totalPrice, o.currency)}
          </div>
        </div>
      </label>
    </li>
  );
}

export default function StaySearch({ plan, update, flush, onSaved, goBasic }: Props) {
  const { data, refreshing, error, refresh, lastRefresh } = useOffers<StayOffer, Resp>(plan.id, "stays", flush, onSaved);
  const [hovered, setHovered] = useState<string | null>(null);
  const [airportCenter, setAirportCenter] = useState<[number, number] | null>(null);
  const [placeQ, setPlaceQ] = useState("");
  const [places, setPlaces] = useState<{ name: string; lat: number; lng: number }[]>([]);
  const [placeErr, setPlaceErr] = useState<string | null>(null);
  const [sort, setSort] = useState<"pp" | "dist">("pp");
  const rooms = parseRooms(plan.rooms);
  const nights = nightsBetween(plan.departDate, plan.returnDate);

  // 목표 지점이 없으면 도착 공항 주변을 보여준다
  useEffect(() => {
    if (!/^[A-Z]{3}$/.test(plan.destIata)) return;
    fetch(`/api/airports?code=${plan.destIata}`)
      .then((r) => r.json())
      .then((j) => j.airport && setAirportCenter([j.airport.lat, j.airport.lng]))
      .catch(() => {});
  }, [plan.destIata]);

  const target: [number, number] | null = plan.targetLat != null && plan.targetLng != null ? [plan.targetLat, plan.targetLng] : null;

  const list = useMemo(() => {
    const l = [...(data?.offers ?? [])];
    if (sort === "dist") l.sort((a, b) => a.distanceKm - b.distanceKm);
    return l;
  }, [data, sort]);

  const sel = plan.selectedStay;
  const selInList = !!sel && list.some((o) => o.id === sel.id);
  const ex = data?.excluded;

  async function searchPlace() {
    setPlaceErr(null);
    try {
      const r = await geocode(placeQ);
      setPlaces(r);
      if (r.length === 0) setPlaceErr("검색 결과가 없습니다.");
    } catch (e) {
      setPlaceErr(e instanceof Error ? e.message : String(e));
    }
  }

  const pick = (lat: number, lng: number) => update({ targetLat: Number(lat.toFixed(6)), targetLng: Number(lng.toFixed(6)) });

  return (
    <div className="flex flex-col gap-4">
      <Card title="3. 숙소 탐색 조건">
        {data?.queryError && (
          <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            {data.queryError}{" "}
            {!/목표 지점/.test(data.queryError) && (
              <button className="underline" onClick={goBasic}>
                기본 입력으로 이동
              </button>
            )}
          </p>
        )}
        <p className="mb-4 text-sm text-slate-600">
          {rooms.ok ? describeRooms(rooms.groups) : "인원 미정"} · {plan.departDate ?? "?"} ~ {plan.returnDate ?? "?"} ({nights}박)
        </p>

        <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
          <div className="flex flex-col gap-2">
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (placeQ.trim()) void searchPlace();
              }}
            >
              <input className={inputCls} placeholder="장소 검색 (예: 도쿄역, 신주쿠역)" value={placeQ} onChange={(e) => setPlaceQ(e.target.value)} aria-label="장소 검색" />
              <Button type="submit">검색</Button>
            </form>
            {placeErr && <p className="text-xs text-red-600">{placeErr}</p>}
            {places.length > 0 && (
              <ul className="max-h-40 overflow-auto rounded-lg border border-slate-200 bg-white text-sm">
                {places.map((p, i) => (
                  <li key={i}>
                    <button
                      className="w-full truncate px-3 py-2 text-left hover:bg-brand-50"
                      onClick={() => {
                        pick(p.lat, p.lng);
                        setPlaces([]);
                      }}
                    >
                      {p.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="h-[340px] sm:h-[420px]">
              <MapPicker
                center={target ?? airportCenter ?? SEOUL}
                target={target}
                radiusKm={plan.maxDistanceKm}
                offers={list}
                selectedId={sel?.id}
                hoveredId={hovered}
                onPick={pick}
                onHover={setHovered}
                onSelect={(o) => update({ selectedStay: o }, { immediate: true })}
              />
            </div>
            <p className="text-xs text-slate-500">
              {target ? `목표 지점: ${target[0].toFixed(5)}, ${target[1].toFixed(5)} — 지도를 클릭하거나 핀을 드래그해 바꿀 수 있습니다.` : "지도를 클릭해 목표 지점을 선택하세요."}
            </p>
          </div>

          <div className="flex flex-col gap-4">
            <Field label={`최대 거리: ${plan.maxDistanceKm}km`} htmlFor="dist" hint="목표 지점으로부터의 직선거리">
              <div className="flex items-center gap-2">
                <input
                  id="dist"
                  type="range"
                  min={0.5}
                  max={20}
                  step={0.5}
                  value={plan.maxDistanceKm}
                  onChange={(e) => update({ maxDistanceKm: Number(e.target.value) })}
                  className="flex-1 accent-brand-500"
                />
                <input
                  aria-label="최대 거리 km"
                  type="number"
                  min={0.1}
                  max={100}
                  step={0.1}
                  className={inputCls + " w-20"}
                  value={plan.maxDistanceKm}
                  onChange={(e) => Number(e.target.value) > 0 && update({ maxDistanceKm: Number(e.target.value) })}
                />
              </div>
            </Field>
            <Field
              label="1박 당 가격대 (1인 부담, 원)"
              htmlFor="price"
              hint={
                rooms.ok
                  ? `방 가격 합계 ÷ ${rooms.total}명 ≤ ${formatMoney(plan.maxPricePerPerson)}. 1박 합계 ${formatMoney(plan.maxPricePerPerson * rooms.total)}까지 허용합니다.`
                  : "1인이 부담하는 1박 금액"
              }
            >
              <input
                id="price"
                type="number"
                min={0}
                step={5000}
                inputMode="numeric"
                className={inputCls}
                value={plan.maxPricePerPerson}
                onChange={(e) => update({ maxPricePerPerson: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
              />
            </Field>
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <p className="mb-1 font-medium text-slate-700">수집 방식</p>
              <ul className="list-disc space-y-1 pl-4">
                <li>Booking.com: 방 크기({rooms.ok ? [...new Set(rooms.groups)].join(", ") : "?"}인)별로 객실 1개씩 검색하고, 같은 숙소의 방 가격을 더합니다.</li>
                <li>Airbnb: {rooms.ok ? rooms.total : "?"}명이 묵을 수 있고 침실이 {rooms.ok ? rooms.groups.length : "?"}개 이상인 집 전체를 검색합니다.</li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <RefreshButton statuses={data?.statuses} refreshing={refreshing} onClick={refresh} disabled={!!data?.queryError} />
            <p className="text-xs text-slate-500">Booking.com·Airbnb를 다시 크롤링합니다. 거리·가격 조건만 바꿀 때는 갱신하지 않아도 바로 다시 걸러집니다.</p>
          </div>
          {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
          <SourceStatusList statuses={data?.statuses} refreshed={lastRefresh} />
        </div>
      </Card>

      {sel && (
        <Card title="선택한 숙소" actions={<Button size="sm" variant="ghost" onClick={() => update({ selectedStay: null }, { immediate: true })}>선택 해제</Button>}>
          {!selInList && <p className="mb-2 text-xs text-amber-700">현재 조건의 목록에는 없는 숙소입니다. 선택 당시 정보로 저장되어 있습니다.</p>}
          <ul>
            <StayRow o={sel} selected hovered={false} onSelect={() => {}} onHover={() => {}} />
          </ul>
        </Card>
      )}

      <Card
        title={
          <>
            숙소 목록 <span className="text-sm font-normal text-slate-500">{list.length}건</span>
          </>
        }
        actions={
          <select aria-label="정렬" className="h-8 rounded-lg border border-slate-300 px-2 text-xs" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="pp">1인 가격 낮은 순</option>
            <option value="dist">가까운 순</option>
          </select>
        }
      >
        {ex && data!.totalCount > 0 && (
          <p className="mb-3 text-xs text-slate-500">
            수집 {data!.totalCount}건 중 제외: 거리 초과 {ex.distance}건 · 1인 가격 초과 {ex.price}건{ex.capacity ? ` · 인원 부족 ${ex.capacity}건` : ""}
          </p>
        )}
        {!data ? (
          <p className="text-sm text-slate-500">불러오는 중…</p>
        ) : list.length === 0 ? (
          <Empty>
            {data.totalCount === 0
              ? "아직 검색 결과가 없습니다. 목표 지점을 정하고 “갱신”을 눌러 숙소를 불러오세요."
              : "조건에 맞는 숙소가 없습니다. 거리나 가격대를 늘려 보세요."}
          </Empty>
        ) : (
          <ul className="flex max-h-[720px] flex-col gap-2 overflow-auto pr-1">
            {list.map((o) => (
              <StayRow
                key={o.id}
                o={o}
                selected={sel?.id === o.id}
                hovered={hovered === o.id}
                onSelect={() => update({ selectedStay: o }, { immediate: true })}
                onHover={(h) => setHovered(h ? o.id : null)}
              />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
