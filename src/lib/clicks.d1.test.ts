import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";

import { attachBindings, type D1Like, type D1Statement } from "@/lib/bindings.server";
import { CLICKS_PER_CLIENT_PER_DAY, recordClick, trendingToday } from "@/lib/clicks.server";
import { TRENDING_MIN_CLICKS } from "@/lib/trending";

/**
 * A D1 stand-in on a real SQLite engine: D1 speaks SQLite, so the upserts, the guarded conflict
 * update and `RETURNING` are exercised as written, without a network.
 */
class SqliteStatement implements D1Statement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly values: unknown[] = [],
  ) {}

  bind(...values: unknown[]): D1Statement {
    return new SqliteStatement(this.db, this.sql, values);
  }

  async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...(this.values as never[])) as
      Record<string, unknown> | undefined;
    if (!row) return null;
    if (column) return (row[column] ?? null) as T | null;
    return row as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
    const results = this.db.prepare(this.sql).all(...(this.values as never[])) as T[];
    return { results };
  }

  async run(): Promise<{ meta: { changes: number } }> {
    const info = this.db.prepare(this.sql).run(...(this.values as never[]));
    return { meta: { changes: Number(info.changes) } };
  }
}

function sqliteD1(db: DatabaseSync = new DatabaseSync(":memory:")): D1Like {
  return { prepare: (query) => new SqliteStatement(db, query) };
}

const at = (day: string) => new Date(`${day}T10:00:00.000Z`);

const open = async (
  id: string,
  day: Date,
  times: number,
  client: string | null = null,
): Promise<void> => {
  for (let i = 0; i < times; i += 1) await recordClick(id, day, client);
};

/** Counts opens with a fresh client per open, so the per-client allowance never gets in the way. */
const openWide = async (id: string, day: Date, times: number): Promise<void> => {
  for (let i = 0; i < times; i += 1) await recordClick(id, day, `${id}-client-${i}`);
};

const rowCount = (db: DatabaseSync, table: string): number =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

afterEach(() => {
  attachBindings(null);
  vi.restoreAllMocks();
});

describe("click counter on D1", () => {
  it("shares counts between instances through the database", async () => {
    const db = new DatabaseSync(":memory:");
    attachBindings({ TRENDING_DB: sqliteD1(db) });

    await openWide("500", at("2026-07-01"), TRENDING_MIN_CLICKS);
    expect(await trendingToday(at("2026-07-01"))).toEqual(["500"]);

    // A second instance: a fresh copy of the module, the same database binding.
    vi.resetModules();
    const freshBindings = await import("@/lib/bindings.server");
    const freshClicks = await import("@/lib/clicks.server");
    freshBindings.attachBindings({ TRENDING_DB: sqliteD1(db) });
    try {
      expect(await freshClicks.trendingToday(at("2026-07-01"))).toEqual(["500"]);
      await openWide("500", at("2026-07-01"), 1);
      expect(await freshClicks.trendingToday(at("2026-07-01"))).toEqual(["500"]);
    } finally {
      freshBindings.attachBindings(null);
    }
  });

  it("accepts a database bound under the generic DB name too", async () => {
    attachBindings({ DB: sqliteD1() });
    await openWide("501", at("2026-07-02"), TRENDING_MIN_CLICKS);
    expect(await trendingToday(at("2026-07-02"))).toEqual(["501"]);
  });

  it("stops counting one client after its daily allowance, and writes nothing for a capped open", async () => {
    const db = new DatabaseSync(":memory:");
    attachBindings({ TRENDING_DB: sqliteD1(db) });
    const day = at("2026-07-03");

    for (let i = 0; i < CLICKS_PER_CLIENT_PER_DAY; i += 1) {
      expect(await recordClick("502", day, "a")).toBe("counted");
    }
    expect(await recordClick("502", day, "a")).toBe("capped");
    const opens = db.prepare("SELECT opens FROM trending_opens WHERE post_id = '502'").get() as {
      opens: number;
    };
    expect(opens.opens).toBe(CLICKS_PER_CLIENT_PER_DAY);
    // The allowance is under the floor, so one client alone can never mark a post.
    expect(await trendingToday(day)).toEqual([]);

    expect(await recordClick("502", day, "b")).toBe("counted");
    expect(await trendingToday(day)).toEqual(["502"]);
  });

  it("holds the allowance under concurrent opens from one client", async () => {
    attachBindings({ TRENDING_DB: sqliteD1() });
    const day = at("2026-07-04");

    const results = await Promise.all(
      Array.from({ length: 10 }, () => recordClick("503", day, "burst")),
    );
    expect(results.filter((result) => result === "counted")).toHaveLength(
      CLICKS_PER_CLIENT_PER_DAY,
    );
    expect(results.filter((result) => result === "capped")).toHaveLength(
      10 - CLICKS_PER_CLIENT_PER_DAY,
    );
  });

  it("ranks the day's posts, keeps the top three and leaves posts below the floor unmarked", async () => {
    attachBindings({ TRENDING_DB: sqliteD1() });
    const day = at("2026-07-05");

    await openWide("601", day, TRENDING_MIN_CLICKS - 1);
    await openWide("1", day, 7);
    await openWide("2", day, 9);
    await openWide("3", day, 8);
    await openWide("4", day, 6);
    expect(await trendingToday(day)).toEqual(["2", "3", "1"]);
  });

  it("starts over when the day turns and deletes the finished day's rows", async () => {
    const db = new DatabaseSync(":memory:");
    attachBindings({ TRENDING_DB: sqliteD1(db) });
    const day = at("2026-07-06");
    const tomorrow = at("2026-07-07");

    await open("504", day, TRENDING_MIN_CLICKS, "a");
    await recordClick("505", tomorrow, "b");

    expect(await trendingToday(tomorrow)).toEqual([]);
    expect(rowCount(db, "trending_opens")).toBe(1);
    expect(rowCount(db, "trending_clients")).toBe(1);
    const days = db.prepare("SELECT DISTINCT day FROM trending_opens").all() as {
      day: string;
    }[];
    expect(days.map((row) => row.day)).toEqual(["2026-07-07"]);
  });

  it("falls back to memory when the database fails, without breaking the open", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken: D1Like = {
      prepare: () => {
        throw new Error("d1 is down");
      },
    };
    attachBindings({ TRENDING_DB: broken });
    const day = at("2026-07-08");

    for (let i = 0; i < TRENDING_MIN_CLICKS; i += 1) {
      expect(await recordClick("506", day, `c${i}`)).toBe("counted");
    }
    expect(await trendingToday(day)).toEqual(["506"]);
  });

  it("ignores anything that is not a post id without touching the database", async () => {
    const prepare = vi.fn();
    attachBindings({ TRENDING_DB: { prepare } as unknown as D1Like });
    for (const id of ["", "not-an-id", "12ab"])
      expect(await recordClick(id, at("2026-07-09"))).toBe("ignored");
    expect(prepare).not.toHaveBeenCalled();
  });
});
