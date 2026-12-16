import type { FlightOffer, StayOffer } from "../types";

export interface FlightQuery {
  origin: string;
  dest: string;
  departDate: string; // YYYY-MM-DD
  returnDate: string;
  adults: number;
}

export interface StayQuery {
  lat: number;
  lng: number;
  radiusKm: number;
  checkin: string;
  checkout: string;
  nights: number;
  groups: number[];
  totalPeople: number;
}

export interface CrawlResult<T> {
  offers: T[];
  /** 사용자가 직접 확인할 수 있는 원본 검색 URL */
  manualUrl: string;
}

export type FlightCrawler = (q: FlightQuery) => Promise<CrawlResult<FlightOffer>>;
export type StayCrawler = (q: StayQuery) => Promise<CrawlResult<StayOffer>>;
