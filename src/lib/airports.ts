import data from "@/data/airports.json";

export interface Airport {
  c: string; // IATA
  n: string; // 영문 이름
  k: string; // 한글 이름(주요 공항만)
  m: string; // 도시
  cc: string; // 국가 코드
  lat: number;
  lng: number;
}

const airports = data as Airport[];
const byCode = new Map(airports.map((a) => [a.c, a]));

export function findAirport(code: string): Airport | undefined {
  return byCode.get(code.toUpperCase());
}

export function searchAirports(q: string, limit = 10): Airport[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const exact = byCode.get(s.toUpperCase());
  const res: Airport[] = exact ? [exact] : [];
  for (const a of airports) {
    if (res.length >= limit) break;
    if (a === exact) continue;
    if (a.c.toLowerCase().startsWith(s) || a.k.includes(q.trim()) || a.n.toLowerCase().includes(s) || a.m.toLowerCase().includes(s)) {
      res.push(a);
    }
  }
  return res;
}
