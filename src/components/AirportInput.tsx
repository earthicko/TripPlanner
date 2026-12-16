"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Airport } from "@/lib/airports";
import { cx, inputCls } from "./ui";

export function airportLabel(a: Airport) {
  return a.k || `${a.n}${a.m ? ` (${a.m})` : ""}`;
}

/** IATA 코드 입력 + 공항 이름/도시 자동완성 */
export default function AirportInput({ label, value, onChange }: { label: string; value: string; onChange: (code: string) => void }) {
  const id = useId();
  const [text, setText] = useState(value);
  const [options, setOptions] = useState<Airport[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [resolved, setResolved] = useState<Airport | null | undefined>(undefined);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => setText(value), [value]);

  // 확정된 코드의 공항 정보
  useEffect(() => {
    if (!/^[A-Z]{3}$/.test(value)) {
      setResolved(value ? null : undefined);
      return;
    }
    let alive = true;
    fetch(`/api/airports?code=${value}`)
      .then((r) => r.json())
      .then((j) => alive && setResolved(j.airport ?? null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [value]);

  // 자동완성
  useEffect(() => {
    if (!open || !text.trim()) {
      setOptions([]);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/airports?q=${encodeURIComponent(text)}`)
        .then((r) => r.json())
        .then((j) => {
          setOptions(j.airports ?? []);
          setActive(0);
        })
        .catch(() => {});
    }, 150);
    return () => clearTimeout(t);
  }, [text, open]);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (a: Airport) => {
    setText(a.c);
    onChange(a.c);
    setOpen(false);
  };

  const commitText = () => {
    const t = text.trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(t) || t === "") {
      setText(t);
      onChange(t);
    }
  };

  const invalid = text.trim() !== "" && !/^[A-Za-z]{3}$/.test(text.trim()) && !open;

  return (
    <div className="flex flex-col gap-1.5" ref={box}>
      <label htmlFor={id} className="text-sm font-medium text-slate-700">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          role="combobox"
          aria-expanded={open && options.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder="IATA 코드 또는 공항/도시 이름 (예: ICN, 나리타)"
          className={cx(inputCls, "uppercase placeholder:normal-case")}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            if (/^[A-Za-z]{3}$/.test(e.target.value.trim())) onChange(e.target.value.trim().toUpperCase());
          }}
          onFocus={() => setOpen(true)}
          onBlur={commitText}
          onKeyDown={(e) => {
            if (!open || options.length === 0) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => Math.min(options.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(options[active]);
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
        {open && options.length > 0 && (
          <ul id={`${id}-list`} role="listbox" className="absolute z-[1200] mt-1 max-h-72 w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
            {options.map((a, i) => (
              <li
                key={a.c}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(a);
                }}
                onMouseEnter={() => setActive(i)}
                className={cx("flex cursor-pointer items-baseline gap-2 px-3 py-2 text-sm", i === active && "bg-brand-50")}
              >
                <span className="w-10 shrink-0 font-mono font-semibold">{a.c}</span>
                <span className="truncate">{airportLabel(a)}</span>
                <span className="ml-auto shrink-0 text-xs text-slate-400">{a.cc}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className={cx("text-xs", invalid || resolved === null ? "text-red-600" : "text-slate-500")}>
        {invalid
          ? "IATA 코드는 영문 3자리입니다."
          : resolved === null
            ? "목록에 없는 코드입니다. 정확한지 확인하세요."
            : resolved
              ? `${resolved.c} · ${airportLabel(resolved)}${resolved.m ? ` · ${resolved.m}` : ""}`
              : "목록에서 선택하거나 코드를 직접 입력하세요."}
      </p>
    </div>
  );
}
