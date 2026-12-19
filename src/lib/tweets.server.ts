import {
  ARCHIVE_STALE_MS,
  ARCHIVE_TTL_MS,
  archiveEpoch,
  invalidateArchive,
  readStoredArchive,
  storeArchive,
  type StoredArchive,
} from "./archive-cache.server";
import { waitUntil } from "./bindings.server";
import { CONTENT_PROP_RE, NO_TEXT_PROP_RE, PREVIEW_PROP_RE } from "./notion-props";
import { dataSourceId, NOTION, NOTION_VERSION } from "./notion-source.server";
import { parsePreview, type Preview, type PreviewMedia } from "./preview-record";
import { TWEET_URL_RE } from "./tweet-link";

export type Tweet = {
  id: string;
  url: string;
  text: string;
  authorName: string;
  authorHandle: string;
  avatar: string | null;
  date: string | null;
  tags: string[];
  category: string | null;
  featured: boolean;
  /** True when the post is in Notion but its preview could not be resolved. */
  degraded: boolean;
  /** The first picture or clip: what the card's box is laid out for, and what a hover preview shows. */
  media: PreviewMedia | null;
  /** Every picture or clip of the post, in its own order. More than one is a carousel. */
  items: PreviewMedia[];
};

export type TweetsResult = {
  tweets: Tweet[];
  error: string | null;
  connected: boolean;
  /** True when this is the last good copy because a refresh failed. */
  stale?: boolean;
  /** ISO time the served archive was fetched, for the stale notice. */
  asOf?: string;
};

/**
 * The archive only shows visual posts: a curated link has to resolve to a photo or a
 * video. A degraded post is kept, because a failed preview draw does not mean the post
 * is text-only — it renders as "Preview unavailable" instead.
 */
export function isVisualPost(post: { media: unknown; degraded: boolean }): boolean {
  return post.media != null || post.degraded;
}

const PAGE_SIZE = 100;
const MAX_PAGES = 10;
const LOAD_CONCURRENCY = 8;
// The Notion checkbox (featured / pinned / pin) marks a post the curator wants kept in
// the hero fan; src/lib/hero.ts gives those posts a tile before the random draw.
const FEATURED_PROP_RE = /^(featured|pinned|pin)$/i;
// New rows are named after the author's @handle. That title is a label, not the post's words: a
// handle-only title must never come back as the caption.
const HANDLE_ONLY_RE = /^@[A-Za-z0-9_]{1,15}$/;
// CONTENT_PROP_RE and PREVIEW_PROP_RE live in ./notion-props: the pipeline that writes a row and
// the archive that reads it have to name the same columns.

type Row = {
  url: string;
  id: string;
  tags: string[];
  category: string | null;
  featured: boolean;
  /** Ticked in Notion when the post on X has no words (only pictures or clips). */
  noText: boolean;
  text: string;
  /** The curator's own date, from a date property; it wins over the post's when it is there. */
  date: string | null;
  /** Present once the row was published: its card is then drawn without asking anyone. */
  preview: Preview | null;
};

function richToText(arr: unknown): string {
  if (!Array.isArray(arr)) return "";
  return arr.map((r) => (r as { plain_text?: string }).plain_text ?? "").join("");
}

export function rowFromPage(page: {
  properties?: Record<string, Record<string, unknown>>;
}): Row | null {
  const props = page.properties ?? {};
  let url = "";
  const tags: string[] = [];
  let category: string | null = null;
  let featured = false;
  let noText = false;
  let named = "";
  let longest = "";
  let date: string | null = null;
  let preview: Preview | null = null;
  for (const [name, p] of Object.entries(props)) {
    const t = p["type"];
    let v = "";
    if (t === "url") v = (p["url"] as string | null) ?? "";
    else if (t === "title") v = richToText(p["title"]);
    else if (t === "rich_text") v = richToText(p["rich_text"]);
    else if (t === "multi_select")
      for (const o of (p["multi_select"] as { name: string }[]) ?? []) tags.push(o.name);
    else if (t === "select") {
      const s = p["select"] as { name: string } | null;
      if (s) category = s.name;
    } else if (t === "checkbox") {
      if (FEATURED_PROP_RE.test(name.trim())) featured = p["checkbox"] === true;
      else if (NO_TEXT_PROP_RE.test(name.trim())) noText = p["checkbox"] === true;
    }
    // A date property is the curator's say over the timeline; the post carries its own date in the
    // preview record, so this one is only read when it is filled in.
    else if (t === "date") {
      const d = p["date"] as { start?: string } | null;
      if (d?.start) date = d.start;
    }
    // The JSON in the preview column is data, not the post's words: read it, then skip the text
    // rules below, so a card's own JSON can never become the card's caption.
    if ((t === "rich_text" || t === "title") && PREVIEW_PROP_RE.test(name.trim())) {
      const kept = parsePreview(richToText(t === "title" ? p["title"] : p["rich_text"]));
      if (kept) {
        preview = kept;
        continue;
      }
    }
    if (!url && TWEET_URL_RE.test(v)) url = v;
    // The link column is never the post's words, and neither is a text property that holds
    // nothing but a status URL.
    const text = v.trim();
    if (
      (t === "rich_text" || t === "title") &&
      text &&
      !TWEET_URL_RE.test(text) &&
      !(t === "title" && HANDLE_ONLY_RE.test(text))
    ) {
      if (CONTENT_PROP_RE.test(name.trim())) {
        if (!named) named = text;
      } else if (text.length > longest.length) longest = text;
    }
  }
  const m = url.match(TWEET_URL_RE);
  if (!m || !m[2]) return null;
  return {
    url: m[0],
    id: m[2],
    tags,
    category,
    featured,
    noText,
    text: named || longest,
    preview,
    date,
  };
}

async function notionRows(): Promise<Row[]> {
  // One integration secret, and the database has to be shared with that integration.
  const token = process.env["NOTION_API_KEY"];
  if (!token) throw new Error("NOT_CONNECTED");
  const headers = {
    Authorization: `Bearer ${token}`,
    "Notion-Version": NOTION_VERSION,
    "Content-Type": "application/json",
  };
  // A configured id may name the data source or the database holding it, as a Notion URL does.
  const dsId = await dataSourceId();
  const rows: Row[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const body: Record<string, unknown> = { page_size: PAGE_SIZE };
    if (cursor) body["start_cursor"] = cursor;
    const r = await fetch(`${NOTION}/data_sources/${dsId}/query`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`Notion query failed [${r.status}]: ${await r.text()}`);
    const j = (await r.json()) as {
      results: never[];
      has_more: boolean;
      next_cursor: string | null;
    };
    for (const p of j.results) {
      const row = rowFromPage(p);
      if (row) rows.push(row);
    }
    if (!j.has_more || !j.next_cursor) break;
    cursor = j.next_cursor;
  }
  return rows;
}

/** A row without a stored card still belongs in the archive; it renders as "Preview unavailable"
 *  until /admin fills it, which is better than dropping a curated post off the wall. */
function degradedTweet(row: Row): Tweet {
  return {
    id: row.id,
    url: row.url,
    tags: row.tags,
    category: row.category,
    featured: row.featured,
    text: row.text,
    authorName: "",
    authorHandle: "",
    avatar: null,
    date: row.date,
    media: null,
    items: [],
    degraded: true,
  };
}

/** The card the row already carries: no network, no third party, nothing that can fail. */
async function loadTweet(row: Row): Promise<Tweet> {
  const preview = row.preview;
  if (!preview) return degradedTweet(row);
  return {
    id: row.id,
    url: row.url,
    tags: row.tags,
    category: row.category,
    featured: row.featured,
    degraded: false,
    media: preview.items[0] ?? null,
    items: preview.items,
    text: row.text,
    authorName: preview.authorName,
    authorHandle: preview.authorHandle,
    avatar: preview.avatar,
    date: row.date ?? preview.date,
  };
}

/** Resolves previews with a small worker pool so a long archive does not open hundreds of sockets at once. */
async function loadTweets(rows: Row[]): Promise<Tweet[]> {
  const out: Tweet[] = new Array(rows.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const index = next++;
      const row = rows[index];
      if (!row) return;
      out[index] = await loadTweet(row);
    }
  };
  await Promise.all(Array.from({ length: Math.min(LOAD_CONCURRENCY, rows.length) }, worker));
  return out.filter((t): t is Tweet => Boolean(t));
}

async function loadArchive(): Promise<TweetsResult> {
  try {
    const rows = await notionRows();
    // Only posts that resolved to a photo or a video belong in the archive.
    const tweets = (await loadTweets(rows)).filter(isVisualPost);
    return { tweets, error: null, connected: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(msg);
    if (msg === "NOT_CONNECTED") return { tweets: [], error: null, connected: false };
    if (msg === "NO_DATABASE")
      return {
        tweets: [],
        error: "No Notion database is shared with the app yet.",
        connected: true,
      };
    return { tweets: [], error: "Couldn't load posts from Notion right now.", connected: true };
  }
}

// The archive is public and changes at curation speed. Two copies are kept: this instance's
// memory for the hot path, and one in KV (src/lib/archive-cache.server.ts) so a fresh
// instance does not pay for the Notion walk and every fxtwitter request again.
let cached: StoredArchive | null = null;
/** The build in flight, and the generation it started under: a newer generation means a new build. */
let refreshing: { epoch: string | null; run: Promise<TweetsResult> } | null = null;

async function refresh(known?: string | null): Promise<TweetsResult> {
  const epoch = known === undefined ? await archiveEpoch() : known;
  // A build that started before an invalidation answers for the old generation and must not be
  // reused after it: the caller gets a fresh walk instead.
  if (refreshing && refreshing.epoch === epoch) return refreshing.run;
  const run = loadArchive()
    .then((result) => {
      // Only a real archive is worth keeping: an error page must not replace the copy that
      // still renders, here or in KV.
      if (result.connected && !result.error) {
        const entry: StoredArchive = { at: Date.now(), epoch: epoch ?? "", result };
        cached = entry;
        storeArchive(entry);
      }
      return result;
    })
    .finally(() => {
      // Only the generation that owns the slot clears it: an older build finishing late must not
      // wipe the reference to the newer one that replaced it.
      if (refreshing?.epoch === epoch) refreshing = null;
    });
  refreshing = { epoch, run };
  return run;
}

/** Answers now, refreshes behind the response (`waitUntil`, so the host keeps it alive). */
function revalidate(): void {
  waitUntil(refresh().catch((error) => console.error(error)));
}

/**
 * Drops both copies of the archive — this instance's memory and the one in KV — so the next
 * request rebuilds it from Notion. Called after publishing or deleting an entry: a wall that
 * misses a new card, or keeps a deleted one, for the freshness window reads as a bug to the
 * person who just changed it.
 *
 * A build already in flight is deliberately left alone. It stamps its result with the generation
 * it started under, so its copy is refused instead of resurrecting what was just cleared.
 */
export async function forgetArchive(): Promise<void> {
  cached = null;
  await invalidateArchive();
}

export async function fetchTweets(): Promise<TweetsResult> {
  const now = Date.now();
  // One small read per request, and the only way a warm instance learns that a publish or delete
  // happened somewhere else: its own copy is fresh by age, but no longer the archive.
  const epoch = await archiveEpoch();

  // Memory is usable only while it names the generation the store agrees on — or when the host has
  // no store at all, and this instance's copy is the only one there is.
  if (cached && epoch !== null && cached.epoch !== epoch) cached = null;
  if (cached && (epoch === null || cached.epoch === epoch)) {
    if (now - cached.at < ARCHIVE_TTL_MS) return dated(cached.result, cached.at);
  }

  // A cold instance starts here. The copy the last refresh stored in KV is good enough to
  // answer with, so the very first reader never waits for Notion and fxtwitter.
  const stored = await readStoredArchive(epoch);
  if (stored) {
    if (!cached || stored.at > cached.at) cached = stored;
    if (now - stored.at < ARCHIVE_TTL_MS) return dated(stored.result, stored.at);
    // Stale-while-revalidate: answer from the copy, replace it behind the response. A copy
    // this old is not just waiting for a refresh, so it is announced in the page.
    revalidate();
    return now - stored.at < ARCHIVE_STALE_MS
      ? stored.result
      : { ...stored.result, stale: true, asOf: new Date(stored.at).toISOString() };
  }

  if (cached) {
    revalidate();
    return dated(cached.result, cached.at);
  }

  const fresh = await refresh(epoch);
  // A refresh never overwrites a good copy, so a cold start that fails can still fall
  // back to it: an archive one refresh old beats an empty page. peekArchive re-reads the
  // module copy rather than the narrowed local, which is null after the cold start.
  const fallback = peekArchive();
  if (fresh.error && fallback) {
    return { ...fallback.result, stale: true, asOf: new Date(fallback.at).toISOString() };
  }
  return dated(fresh, now);
}

/**
 * The same archive, saying when it was read. Every answer carries the time of the copy it is
 * serving — a fresh one included — because "as of when" is a fact an engine cannot recover from
 * the cards, and one only a stale page used to state was a fact the site kept to itself.
 */
function dated(result: TweetsResult, at: number): TweetsResult {
  return result.asOf ? result : { ...result, asOf: new Date(at).toISOString() };
}

/** Cached copy for tests and diagnostics; a stale read says how old it is. */
export function peekArchive(): { at: number; result: TweetsResult } | null {
  return cached ? { at: cached.at, result: cached.result } : null;
}
