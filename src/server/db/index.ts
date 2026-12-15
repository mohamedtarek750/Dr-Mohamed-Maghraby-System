import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const g = globalThis as unknown as { __pg?: ReturnType<typeof postgres> };
const url = process.env.DATABASE_URL;

export const sql =
  g.__pg ??
  postgres(url || "postgres://invalid:invalid@127.0.0.1:1/invalid", {
    max: process.env.VITEST ? 25 : 5,
    prepare: false,
    idle_timeout: 20,
    // a sleeping database (the early-morning job, the first visitor of the day) can take several seconds to wake
    connect_timeout: 30,
    onnotice: () => {},
  });
g.__pg = sql;

export const db = drizzle(sql, { schema });
export type DB = typeof db;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type DbOrTx = DB | Tx;
export { schema };
