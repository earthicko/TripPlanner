export type FlightSource = "naver" | "skyscanner";
export type StaySource = "booking" | "airbnb";
export type CrawlSource = FlightSource | StaySource;

export const SOURCE_LABEL: Record<CrawlSource, string> = {
  naver: "네이버 항공권",
  skyscanner: "스카이스캐너",
  booking: "Booking.com",
  airbnb: "Airbnb",
};

export interface FlightLeg {
  from: string; // IATA
  to: string;
  /** 현지 시각 "YYYY-MM-DDTHH:mm" */
  depart: string;
  arrive: string;
  stops: number;
  durationMin?: number;
  flightNos?: string;
}

export interface FlightOffer {
  id: string;
  source: FlightSource;
  airline: string;
  outbound: FlightLeg;
  inbound: FlightLeg;
  /** 성인 1인 왕복 가격 */
  pricePerPerson: number;
  /** 전체 인원 가격 */
  totalPrice: number;
  currency: string;
  deepLink: string;
}

export interface StayRoom {
  guests: number;
  /** 이 방의 1박 가격 */
  pricePerNight: number;
  roomName?: string;
}

export interface StayOffer {
  id: string;
  source: StaySource;
  name: string;
  lat: number;
  lng: number;
  distanceKm: number;
  rooms: StayRoom[];
  perNightTotal: number;
  perPersonPerNight: number;
  nights: number;
  totalPrice: number;
  currency: string;
  rating?: number;
  imageUrl?: string;
  deepLink: string;
}

export interface Plan {
  id: string;
  name: string;
  rooms: string;
  departDate: string | null; // YYYY-MM-DD
  returnDate: string | null;
  originIata: string;
  destIata: string;
  outTimeFrom: string; // HH:mm
  outTimeTo: string;
  retTimeFrom: string;
  retTimeTo: string;
  targetLat: number | null;
  targetLng: number | null;
  maxDistanceKm: number;
  maxPricePerPerson: number; // 원, 1인 1박
  selectedFlight: FlightOffer | null;
  selectedStay: StayOffer | null;
  createdAt: string;
  updatedAt: string;
}

export interface SourceStatus {
  source: CrawlSource;
  status: "ok" | "error" | "blocked" | "cooldown" | "skipped" | "never" | "waiting" | "rejected";
  message?: string;
  fetchedAt?: string;
  count?: number;
  retryAfterSec?: number;
  manualUrl?: string;
  /** 항공권 가져오기 세션이 열려 있는지 (앱이 결과를 자동으로 다시 불러온다) */
  active?: boolean;
  expiresAt?: string;
}
