import { sqliteTable, text, integer, real, index } from "drizzle-orm/sqlite-core";

export const plans = sqliteTable("plans", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  rooms: text("rooms").notNull().default("2"),
  departDate: text("depart_date"),
  returnDate: text("return_date"),
  originIata: text("origin_iata").notNull().default("ICN"),
  destIata: text("dest_iata").notNull().default(""),
  outTimeFrom: text("out_time_from").notNull().default("06:00"),
  outTimeTo: text("out_time_to").notNull().default("12:00"),
  retTimeFrom: text("ret_time_from").notNull().default("12:00"),
  retTimeTo: text("ret_time_to").notNull().default("22:00"),
  targetLat: real("target_lat"),
  targetLng: real("target_lng"),
  maxDistanceKm: real("max_distance_km").notNull().default(3),
  maxPricePerPerson: integer("max_price_per_person").notNull().default(80000),
  selectedFlight: text("selected_flight"), // JSON 스냅샷
  selectedStay: text("selected_stay"), // JSON 스냅샷
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** 크롤링 결과 캐시. data = FlightOffer JSON */
export const flightOffers = sqliteTable(
  "flight_offers",
  {
    id: text("id").notNull(),
    planId: text("plan_id").notNull(),
    source: text("source").notNull(),
    price: integer("price").notNull(),
    data: text("data").notNull(),
    fetchedAt: text("fetched_at").notNull(),
  },
  (t) => [index("flight_offers_plan").on(t.planId)],
);

/** data = StayOffer JSON */
export const stayOffers = sqliteTable(
  "stay_offers",
  {
    id: text("id").notNull(),
    planId: text("plan_id").notNull(),
    source: text("source").notNull(),
    price: integer("price").notNull(),
    data: text("data").notNull(),
    fetchedAt: text("fetched_at").notNull(),
  },
  (t) => [index("stay_offers_plan").on(t.planId)],
);

/** 크롤링 실행 기록: 소스별 1분 제한과 상태 표시에 사용 */
export const crawlRuns = sqliteTable(
  "crawl_runs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    source: text("source").notNull(),
    planId: text("plan_id").notNull(),
    startedAt: integer("started_at").notNull(), // epoch ms
    status: text("status").notNull(), // running | ok | error | blocked
    message: text("message"),
    count: integer("count"),
    manualUrl: text("manual_url"),
  },
  (t) => [index("crawl_runs_source").on(t.source, t.startedAt)],
);

/**
 * 항공권 가져오기 세션: 앱에서 "○○에서 열기"를 누르면 만들어지고,
 * Firefox 확장이 보낸 검색 결과를 어느 계획에 넣을지 정하는 데 쓴다.
 */
export const importSessions = sqliteTable(
  "import_sessions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    planId: text("plan_id").notNull(),
    source: text("source").notNull(),
    createdAt: integer("created_at").notNull(), // epoch ms
    expiresAt: integer("expires_at").notNull(),
    lastImportAt: integer("last_import_at"),
    lastCount: integer("last_count"),
    totalCount: integer("total_count").notNull().default(0),
    lastStatus: text("last_status"), // ok | rejected
    lastMessage: text("last_message"),
  },
  (t) => [index("import_sessions_source").on(t.source, t.createdAt), index("import_sessions_plan").on(t.planId, t.source)],
);
