/**
 * Real post texts for rows whose only title text is the author's @handle.
 *
 * New rows are named after the author's @handle while the post's words live in a content column.
 * Rows written while the data source had no such column kept only the handle as their title, so
 * the list showed the handle again as the caption. This module fills that gap:
 *
 *   1. a scan reads Notion and names the rows that have no post text yet (nothing else);
 *   2. one row at a time, the post's text is read from the preview endpoint, a `Content`
 *      rich-text column is added to the data source when none exists, and the text is written into
 *      the row; the stored archive is dropped so the next page load already shows it.
 *
 * A row that already has text is left alone, and a failure on one post is reported so the caller
 * can continue with the rest and a retry picks it up again.
 */
import { hostedRows, notionFetch } from "./notion-data.server";
import {
  dataSource,
  ensureContentProperty,
  fetchPost,
  POST_TEXT_LIMIT,
  richTextProperty,
} from "./publish.server";
import { forgetArchive, rowFromPage } from "./tweets.server";

export type PostText = { id: string; pageId: string; link: string };

export type PostTextScan = {
  /** Rows that have no post text yet. */
  posts: PostText[];
  /** Post rows the scan compared against, so a surprising answer can be read in context. */
  entries: number;
  /** False when the data source has no content column; filling adds one. */
  hasContent: boolean;
};

/** What still lacks a post text. Reads Notion only; touches nothing. */
export async function scanPostTexts(): Promise<PostTextScan> {
  const source = await dataSource();
  const rows = await hostedRows(source);
  const posts: PostText[] = [];
  for (const { pageId, row } of rows) {
    if (row.text.trim() !== "") continue;
    posts.push({ id: row.id, pageId, link: row.url });
  }
  return { posts, entries: rows.length, hasContent: Boolean(source.content) };
}

export type PostTextTarget = { id: string; pageId: string };

export type PostTextResult = {
  id: string;
  link: string;
  /** True when the row was patched; false when it already carried a post text. */
  updated: boolean;
};

/**
 * Writes one post's real text into its Notion row. A row that already has text is left as it is;
 * a row whose title is only the author's @handle reads the words from X instead.
 */
export async function fillPostText(target: PostTextTarget): Promise<PostTextResult> {
  const source = await dataSource();
  const page = await notionFetch(`/pages/${target.pageId}`);
  const row = rowFromPage(page);
  if (!row) throw new Error("That Notion row is gone or no longer names a post. Scan again.");
  if (row.id !== target.id) {
    throw new Error("That Notion row belongs to a different post now. Scan again.");
  }
  if (row.text.trim() !== "") {
    return { id: row.id, link: row.url, updated: false };
  }

  const tweet = await fetchPost(row.id);
  const text = String(tweet["text"] ?? "")
    .trim()
    .slice(0, POST_TEXT_LIMIT);
  if (!text) throw new Error("The post on X has no text to add.");

  const property = await ensureContentProperty(source);
  await notionFetch(`/pages/${target.pageId}`, {
    method: "PATCH",
    body: JSON.stringify({ properties: { [property]: richTextProperty(text) } }),
  });
  await forgetArchive();
  return { id: row.id, link: row.url, updated: true };
}
