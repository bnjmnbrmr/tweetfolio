import { filesUnder, removePaths } from "./github-commit.server";
import { dataSourceId, NOTION, NOTION_VERSION } from "./notion-source.server";
import { forgetArchive } from "./tweets.server";
import { statusId, TWEET_URL_RE } from "./tweet-link";

/**
 * The media an entry left behind.
 *
 * A row can leave Notion while its files stay in the repository: a post deleted or replaced there
 * never tells GitHub anything, so `media/<author>/<post>/` keeps its pictures, jsDelivr keeps
 * serving them and the branch grows one card at a time. This module compares the two sides — the
 * post ids the data source still holds against the folders in `media/` — and can remove the folders
 * that belong to no entry.
 *
 * Nothing here reads a Notion entry as live unless its link says so: a row whose card failed to
 * resolve, or that carries no preview yet, is still an entry, and its files are not leftovers.
 */

const MEDIA_DIR = "media";
const PAGE_SIZE = 100;
/** Twenty pages of a hundred rows: far past a curated archive, and a stop rather than a hang. */
const MAX_PAGES = 20;
/** One commit per this many deleted files, so a large cleanup still lands in answerable requests. */
const FILES_PER_COMMIT = 500;

export type Leftover = { folder: string; id: string; files: number };
export type CleanupScan = {
  leftovers: Leftover[];
  /** Files across every leftover folder. */
  files: number;
  /** Entries the scan compared against, so a surprising answer can be read in context. */
  entries: number;
};

type NotionPage = { id?: string; properties?: Record<string, Record<string, unknown>> };

function plain(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value.map((part) => (part as { plain_text?: string }).plain_text ?? "").join("");
}

type Row = { pageId: string; id: string; link: string };

/**
 * Every row the data source still holds, with the post id and link its properties carry — a URL
 * column, but also the text columns an older row may have kept the link in.
 */
async function liveRows(): Promise<Row[]> {
  const token = process.env["NOTION_API_KEY"];
  if (!token) throw new Error("NOTION_API_KEY is not set.");
  const id = await dataSourceId();
  const rows: Row[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const body: Record<string, unknown> = { page_size: PAGE_SIZE };
    if (cursor) body["start_cursor"] = cursor;
    const response = await fetch(`${NOTION}/data_sources/${id}/query`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Notion-Version": NOTION_VERSION,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      throw new Error(
        `Notion query failed [${response.status}]: ${(await response.text()).slice(0, 300)}`,
      );
    }
    const answer = (await response.json()) as {
      results?: NotionPage[];
      has_more?: boolean;
      next_cursor?: string | null;
    };
    for (const row of answer.results ?? []) {
      let link = "";
      for (const property of Object.values(row.properties ?? {})) {
        const type = property["type"];
        const values =
          type === "url"
            ? [property["url"]]
            : type === "title"
              ? [plain(property["title"])]
              : type === "rich_text"
                ? [plain(property["rich_text"])]
                : [];
        for (const value of values) {
          if (typeof value !== "string") continue;
          const found = value.match(TWEET_URL_RE);
          if (!found?.[2]) continue;
          link = found[0];
          break;
        }
        if (link) break;
      }
      const found = link.match(TWEET_URL_RE);
      if (!row.id || !found?.[2]) continue;
      rows.push({ pageId: row.id, id: found[2], link });
    }
    if (!answer.has_more || !answer.next_cursor) break;
    cursor = answer.next_cursor;
  }
  return rows;
}

/**
 * The ids the leftovers scan compares against. A row without a preview is still an entry, so its
 * folder is never swept: the id comes from the link, not from the card.
 */
async function liveIds(): Promise<Set<string>> {
  return new Set((await liveRows()).map((row) => row.id));
}

/** `media/<author>/<post>/<file>` → `media/<author>/<post>`; anything else is not a card's file. */
function folderOf(path: string): string | null {
  const parts = path.split("/");
  if (parts.length < 4 || parts[0] !== MEDIA_DIR || !parts[1] || !parts[2]) return null;
  // A path that walks itself somewhere else is not a card's file, whatever it is.
  if (parts.some((part) => part === "." || part === "..")) return null;
  return `${MEDIA_DIR}/${parts[1]}/${parts[2]}`;
}

/** Folders holding files but no entry, one per post id, with the number of files each keeps. */
export function leftoverFolders(files: string[], ids: Set<string>): Leftover[] {
  const byFolder = new Map<string, Leftover>();
  for (const path of files) {
    const folder = folderOf(path);
    if (!folder) continue;
    const id = folder.split("/")[2] as string;
    if (ids.has(id)) continue;
    const known = byFolder.get(folder);
    if (known) known.files += 1;
    else byFolder.set(folder, { folder, id, files: 1 });
  }
  return [...byFolder.values()].sort((a, b) => a.folder.localeCompare(b.folder));
}

/** The files that make up one post's folder — `media/<author>/<id>/…`, or none. */
export function filesOfPost(
  paths: string[],
  id: string,
): { folder: string | null; paths: string[] } {
  let folder: string | null = null;
  const own: string[] = [];
  for (const path of paths) {
    const candidate = folderOf(path);
    if (!candidate || candidate.split("/")[2] !== id) continue;
    folder = candidate;
    own.push(path);
  }
  return { folder, paths: own };
}

async function inspect(): Promise<{ paths: string[]; ids: Set<string>; leftovers: Leftover[] }> {
  const [paths, ids] = await Promise.all([filesUnder(`${MEDIA_DIR}/`), liveIds()]);
  // A failed read of Notion must never look like "no entries left": that would delete every card.
  if (ids.size === 0) {
    throw new Error(
      "Notion answered with no entries at all, so every folder would look like a leftover. Nothing was deleted.",
    );
  }
  return { paths, ids, leftovers: leftoverFolders(paths, ids) };
}

/** What the cleanup would remove, and what it compared to say so. Touches nothing. */
export async function scanLeftovers(): Promise<CleanupScan> {
  const { leftovers, ids } = await inspect();
  return {
    leftovers,
    files: leftovers.reduce((sum, folder) => sum + folder.files, 0),
    entries: ids.size,
  };
}

/**
 * Removes the files of every leftover folder, in commits of {@link FILES_PER_COMMIT}, and answers
 * what it found before deleting. The scan is fresh, so a folder that gained a row in the meantime
 * stays where it is — the decision is always made against Notion as it is now, not a stale page.
 */
export async function removeLeftovers(): Promise<
  CleanupScan & { removed: number; commits: number }
> {
  const { paths, ids, leftovers } = await inspect();
  if (leftovers.length === 0)
    return { leftovers, files: 0, entries: ids.size, removed: 0, commits: 0 };
  const doomed = new Set(leftovers.map((folder) => folder.folder));
  const removing = paths.filter((path) => {
    const folder = folderOf(path);
    return folder !== null && doomed.has(folder);
  });
  return {
    leftovers,
    files: removing.length,
    entries: ids.size,
    removed: leftovers.length,
    commits: await deleteFiles(removing, "of deleted entries"),
  };
}

/** Deletes files in commits of {@link FILES_PER_COMMIT}, and answers how many commits that took. */
async function deleteFiles(paths: string[], what: string): Promise<number> {
  const parts = Math.ceil(paths.length / FILES_PER_COMMIT);
  let commits = 0;
  for (let offset = 0; offset < paths.length; offset += FILES_PER_COMMIT) {
    const part = paths.slice(offset, offset + FILES_PER_COMMIT);
    const suffix = parts > 1 ? ` (${Math.floor(offset / FILES_PER_COMMIT) + 1}/${parts})` : "";
    await removePaths(
      part,
      `Remove ${part.length} media file${part.length === 1 ? "" : "s"} ${what}${suffix}`,
    );
    commits += 1;
  }
  return commits;
}

export type EntryScan = {
  id: string;
  /** The post's link as the row stores it — or the one pasted, when only files remain. */
  link: string;
  pageId: string | null;
  folder: string | null;
  files: number;
};

/**
 * What deleting one entry would remove: its Notion row, its media folder, or both. A link that
 * matches neither answers null — the caller says so — because media without a row is exactly what
 * the leftovers scan is for.
 */
export async function scanEntry(link: string): Promise<EntryScan | null> {
  const id = statusId(link);
  if (!id) throw new Error("That is not a post link or a post id.");
  const [rows, paths] = await Promise.all([liveRows(), filesUnder(`${MEDIA_DIR}/`)]);
  const row = rows.find((candidate) => candidate.id === id);
  const own = filesOfPost(paths, id);
  if (!row && !own.folder) return null;
  return {
    id,
    link: row?.link ?? `https://x.com/i/status/${id}`,
    pageId: row?.pageId ?? null,
    folder: own.folder,
    files: own.paths.length,
  };
}

/**
 * Moves the row to Notion's trash — the API cannot delete a page for good. Version 2025-09-03
 * names the flag `archived`; `in_trash` only becomes the accepted spelling in 2026-03-11.
 */
async function trashPage(pageId: string): Promise<void> {
  const token = process.env["NOTION_API_KEY"];
  if (!token) throw new Error("NOTION_API_KEY is not set.");
  const response = await fetch(`${NOTION}/pages/${pageId}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ archived: true }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(
      `Notion could not trash the entry [${response.status}]: ${(await response.text()).slice(0, 300)}`,
    );
  }
}

/** A link that names no row and no media folder: a 404, not a server fault. */
export class EntryNotFound extends Error {}

export type EntryRemoval = EntryScan & { commits: number };

/**
 * Deletes one entry: its row first, then its media folder.
 *
 * The order is the safety: if trashing the row fails, no file is touched and the entry still has
 * its card. Files left behind by a failed delete are what the leftovers scan exists to find, and a
 * fresh scan here means the row and folder removed are the ones that exist now.
 */
export async function removeEntry(link: string): Promise<EntryRemoval> {
  const entry = await scanEntry(link);
  if (!entry) throw new EntryNotFound("That link matches no Notion entry and no media folder.");
  const paths = entry.folder
    ? (await filesUnder(`${MEDIA_DIR}/`)).filter((path) => folderOf(path) === entry.folder)
    : [];
  if (entry.pageId) {
    /* The old create-always publish could leave more than one row for the same post; take every
     * one of them out, or a duplicate card would survive the delete. */
    const rows = (await liveRows()).filter((row) => row.id === entry.id);
    const pageIds = rows.length > 0 ? rows.map((row) => row.pageId) : [entry.pageId];
    for (const pageId of pageIds) await trashPage(pageId);
    // The wall is a cached copy of Notion: without this the deleted card is served for minutes.
    await forgetArchive();
  }
  const commits = await deleteFiles(paths, `of ${entry.link}`);
  return { ...entry, files: paths.length, commits };
}
