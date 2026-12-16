import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";
import { log } from "../log";

const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  rooms TEXT NOT NULL DEFAULT '2',
  depart_date TEXT,
  return_date TEXT,
  origin_iata TEXT NOT NULL DEFAULT 'ICN',
  dest_iata TEXT NOT NULL DEFAULT '',
  out_time_from TEXT NOT NULL DEFAULT '06:00',
  out_time_to TEXT NOT NULL DEFAULT '12:00',
  ret_time_from TEXT NOT NULL DEFAULT '12:00',
  ret_time_to TEXT NOT NULL DEFAULT '22:00',
  target_lat REAL,
  target_lng REAL,
  max_distance_km REAL NOT NULL DEFAULT 3,
  max_price_per_person INTEGER NOT NULL DEFAULT 80000,
  selected_flight TEXT,
  selected_stay TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS flight_offers (
  id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  source TEXT NOT NULL,
  price INTEGER NOT NULL,
  data TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS flight_offers_plan ON flight_offers(plan_id);
CREATE TABLE IF NOT EXISTS stay_offers (
  id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  source TEXT NOT NULL,
  price INTEGER NOT NULL,
  data TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS stay_offers_plan ON stay_offers(plan_id);
CREATE TABLE IF NOT EXISTS crawl_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  message TEXT,
  count INTEGER,
  manual_url TEXT
);
CREATE INDEX IF NOT EXISTS crawl_runs_source ON crawl_runs(source, started_at);
CREATE TABLE IF NOT EXISTS import_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_import_at INTEGER,
  last_count INTEGER,
  total_count INTEGER NOT NULL DEFAULT 0,
  last_status TEXT,
  last_message TEXT
);
CREATE INDEX IF NOT EXISTS import_sessions_source ON import_sessions(source, created_at);
CREATE INDEX IF NOT EXISTS import_sessions_plan ON import_sessions(plan_id, source);
`;

type DB = BetterSQLite3Database<typeof schema>;

const g = globalThis as unknown as { __tripDb?: DB };

export function getDb(): DB {
  if (g.__tripDb) return g.__tripDb;
  const file = process.env.TRIP_DB ?? path.join(process.cwd(), "data", "trip.db");
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.exec(BOOTSTRAP_SQL);
  // 서버가 비정상 종료돼 'running'으로 남은 기록 정리
  sqlite.prepare("UPDATE crawl_runs SET status='error', message='서버 재시작으로 중단됨' WHERE status='running'").run();
  g.__tripDb = drizzle(sqlite, { schema });
  const plans = (sqlite.prepare("SELECT COUNT(*) AS n FROM plans").get() as { n: number }).n;
  log.info("db", "SQLite 준비 완료", { file, plans });
  return g.__tripDb;
}

export { schema };
