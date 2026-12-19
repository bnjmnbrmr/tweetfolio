/**
 * Counts one post's opens per day and names the day's most opened few.
 *
 * In production the counts live in a Cloudflare D1 database, shared by every instance and kept
 * until the UTC day ends, so the mark does not restart with an instance or a deploy. D1's free
 * plan allows 100,000 rows written and five million rows read a day: a thousand readers, each
 * using the four counted opens a day they are allowed, cost at most about eight thousand writes
 * and a few thousand reads — comfortably inside it. A small KV counter would not do: KV's free
 * plan allows only 1,000 writes a day, which a thousand readers pass before lunch.
 *
 * Without a database binding (local development, tests, or a deployment whose database is not
 * created yet) the counts live in this instance's memory, as they always did, and restart with it.
 *
 * An open only counts when it comes from a client that has not spent its daily allowance yet, so
 * one script cannot carry a post onto the mark on its own. The allowance is charged and checked in
 * one statement, and the conflict update is skipped once it is spent, so concurrent opens cannot
 * slip past the cap and a capped open writes nothing. The client is an opaque daily hash (see
 * client-id.server.ts), never the address itself.
 */
import { d1Binding, type D1Like } from "./bindings.server";
import { topTrending, TRENDING_MIN_CLICKS, TRENDING_TOP } from "./trending";

/**
 * Opens per client and day that are counted. Deliberately below the floor: a single client can
 * never get a post there by itself, while a reader working through the archive still counts.
 */
export const CLICKS_PER_CLIENT_PER_DAY = 4;

const ID_RE = /^\d{1,25}$/;
/** The binding the database is expected under, and the generic name it may have been given. */
const D1_NAMES = ["TRENDING_DB", "DB"] as const;

const dayKey = (now: Date) => now.toISOString().slice(0, 10);

/** What became of one open: counted, a made-up id, or over the client's daily allowance. */
export type ClickResult = "counted" | "ignored" | "capped";

/* --- D1 ------------------------------------------------------------------------------------- */

/* The tables are created on first use, once per database object: a deployment needs no separate
 * migration step. The rank index serves the "top three today" read without scanning the day. */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS trending_opens (
     day TEXT NOT NULL,
     post_id TEXT NOT NULL,
     opens INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (day, post_id)
   )`,
  `CREATE INDEX IF NOT EXISTS trending_opens_rank
     ON trending_opens (day, opens DESC, post_id)`,
  `CREATE TABLE IF NOT EXISTS trending_clients (
     day TEXT NOT NULL,
     client TEXT NOT NULL,
     opens INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (day, client)
   )`,
];

const ready = new WeakMap<object, Promise<void>>();

function tables(db: D1Like): Promise<void> {
  let pending = ready.get(db);
  if (!pending) {
    pending = (async () => {
      for (const sql of SCHEMA) await db.prepare(sql).run();
    })().catch((error: unknown) => {
      ready.delete(db);
      throw error;
    });
    ready.set(db, pending);
  }
  return pending;
}

/* Finished days are removed on the first call of a new day on this instance; `day < today` spares
 * today, so a request just after midnight cannot erase the day it is counting. */
const pruned = new WeakMap<object, string>();

async function prune(db: D1Like, today: string): Promise<void> {
  if (pruned.get(db) === today) return;
  pruned.set(db, today);
  try {
    await db.prepare("DELETE FROM trending_opens WHERE day < ?").bind(today).run();
    await db.prepare("DELETE FROM trending_clients WHERE day < ?").bind(today).run();
  } catch (error) {
    pruned.delete(db);
    console.error("trending: could not remove finished days", error);
  }
}

async function recordInD1(
  db: D1Like,
  id: string,
  day: string,
  client: string | null,
): Promise<ClickResult> {
  await tables(db);
  await prune(db, day);
  if (client) {
    const guard = await db
      .prepare(
        `INSERT INTO trending_clients (day, client, opens) VALUES (?, ?, 1)
         ON CONFLICT(day, client) DO UPDATE SET opens = opens + 1 WHERE opens < ?
         RETURNING opens`,
      )
      .bind(day, client, CLICKS_PER_CLIENT_PER_DAY)
      .first<{ opens: number }>();
    if (!guard) return "capped";
  }
  await db
    .prepare(
      `INSERT INTO trending_opens (day, post_id, opens) VALUES (?, ?, 1)
       ON CONFLICT(day, post_id) DO UPDATE SET opens = opens + 1`,
    )
    .bind(day, id)
    .run();
  return "counted";
}

async function trendingInD1(db: D1Like, day: string): Promise<string[]> {
  await tables(db);
  await prune(db, day);
  const { results } = await db
    .prepare(
      `SELECT post_id FROM trending_opens
       WHERE day = ? AND opens >= ?
       ORDER BY opens DESC, post_id ASC
       LIMIT ?`,
    )
    .bind(day, TRENDING_MIN_CLICKS, TRENDING_TOP)
    .all<{ post_id: string }>();
  return (results ?? []).map((row) => row.post_id);
}

/* --- Memory fallback ------------------------------------------------------------------------ */

let memoryDay = "";
let memoryCounts = new Map<string, number>();
let memoryGuards = new Map<string, number>();

/** A new UTC day is a new map: nothing from yesterday can reach the mark today. */
function rollMemory(now: Date): void {
  const today = dayKey(now);
  if (today !== memoryDay) {
    memoryDay = today;
    memoryCounts = new Map();
    memoryGuards = new Map();
  }
}

function remember(id: string, now: Date): void {
  rollMemory(now);
  memoryCounts.set(id, (memoryCounts.get(id) ?? 0) + 1);
}

function chargeMemory(day: string, client: string): boolean {
  const key = `${day}|${client}`;
  const next = (memoryGuards.get(key) ?? 0) + 1;
  memoryGuards.set(key, next);
  return next <= CLICKS_PER_CLIENT_PER_DAY;
}

function memoryTrending(now: Date): string[] {
  if (dayKey(now) !== memoryDay) return [];
  return topTrending(memoryCounts);
}

function recordInMemory(id: string, now: Date, client: string | null): ClickResult {
  const day = dayKey(now);
  // The day has to roll before the allowance is charged, or the reset would wipe the first
  // click's charge and hand the client one extra open.
  rollMemory(now);
  if (client && !chargeMemory(day, client)) return "capped";
  remember(id, now);
  return "counted";
}

/* --- Public --------------------------------------------------------------------------------- */

/**
 * Counts one open of a post. Anything that is not a post id is ignored, and `client` (an opaque
 * per-day handle, null when the request carries no address) enforces the daily cap. A failing
 * database falls back to this instance's memory rather than breaking the trip to X.
 */
export async function recordClick(
  id: string,
  now: Date = new Date(),
  client: string | null = null,
): Promise<ClickResult> {
  if (!ID_RE.test(id)) return "ignored";
  const db = d1Binding(D1_NAMES);
  if (db) {
    try {
      return await recordInD1(db, id, dayKey(now), client);
    } catch (error) {
      console.error("trending: D1 did not take the open, counting in memory", error);
    }
  }
  return recordInMemory(id, now, client);
}

/** The posts that earned the mark today, most opened first. */
export async function trendingToday(now: Date = new Date()): Promise<string[]> {
  const db = d1Binding(D1_NAMES);
  if (db) {
    try {
      return await trendingInD1(db, dayKey(now));
    } catch (error) {
      console.error("trending: D1 did not answer, reading memory", error);
    }
  }
  return memoryTrending(now);
}
