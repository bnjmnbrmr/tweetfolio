/**
 * Shared Notion data access for the archive maintenance jobs.
 *
 * Small copies and post texts both walk every row of the data source once and then work one row at
 * a time. Keeping the request wrapper and the query loop here means pagination or a timeout fix
 * lands in both jobs at once.
 */
import { NOTION, NOTION_VERSION } from "./notion-source.server";
import { rowFromPage } from "./tweets.server";

const TIMEOUT_MS = 60_000;
const PAGE_SIZE = 100;
/** Twenty pages of a hundred rows: far past a curated archive, and a stop rather than a hang. */
const MAX_PAGES = 20;

export type NotionPage = { id?: string; properties?: Record<string, Record<string, unknown>> };

export type NotionAnswer = NotionPage & {
  results?: NotionPage[];
  has_more?: boolean;
  next_cursor?: string | null;
};

export async function notionFetch(path: string, init: RequestInit = {}): Promise<NotionAnswer> {
  const token = process.env["NOTION_API_KEY"];
  if (!token) throw new Error("NOTION_API_KEY is not set.");
  const response = await fetch(`${NOTION}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      "notion-version": NOTION_VERSION,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Notion answered ${response.status}: ${body.slice(0, 300)}`);
  return body ? (JSON.parse(body) as NotionAnswer) : {};
}

export type HostedRow = { pageId: string; row: NonNullable<ReturnType<typeof rowFromPage>> };

/** Every row of the data source that names a post, with its Notion page id. */
export async function hostedRows(source: { id: string }): Promise<HostedRow[]> {
  const rows: HostedRow[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const body: Record<string, unknown> = { page_size: PAGE_SIZE };
    if (cursor) body["start_cursor"] = cursor;
    const answer = await notionFetch(`/data_sources/${source.id}/query`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    for (const row of answer.results ?? []) {
      if (!row.id) continue;
      const parsed = rowFromPage(row);
      if (parsed) rows.push({ pageId: row.id, row: parsed });
    }
    if (!answer.has_more || !answer.next_cursor) break;
    cursor = answer.next_cursor;
  }
  return rows;
}
