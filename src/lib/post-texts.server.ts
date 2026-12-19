/**
 * Real post texts for rows whose only title text is the author's @handle.
 *
 * New rows are named after the author's @handle while the post's words live in a content column.
 * Rows written while the data source had no such column kept only the handle as their title, so
 * the archive could read the handle as the post's words (the search and card descriptions use
 * them; the list view never prints them). This module fills that gap:
 *
 *   1. a scan reads Notion and names the rows that have no post text yet (nothing else);
 *   2. one row at a time, the post's text is read from the preview endpoint, a `Content`
 *      rich-text column is added to the data source when none exists, and the text is written into
 *      the row; the stored archive is dropped so the next page load already shows it.
 *
 * A row that already has text is left alone. A post that is only pictures or clips has no words
 * on X: the row gets a tick in the `No text on X` checkbox (added when missing), and the scan
 * skips ticked rows from then on, treating them as done. A failure on one post is reported so the
 * caller can continue with the rest and a retry picks it up again.
 */
import { hostedRows, notionFetch } from "./notion-data.server";
import {
  dataSource,
  ensureContentProperty,
  ensureNoTextProperty,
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
  /** Rows ticked as having no text on X; the scan skips them as done. */
  noText: number;
};

/** What still lacks a post text. Reads Notion only; touches nothing. */
export async function scanPostTexts(): Promise<PostTextScan> {
  const source = await dataSource();
  const rows = await hostedRows(source);
  const posts: PostText[] = [];
  let noText = 0;
  for (const { pageId, row } of rows) {
    if (row.text.trim() !== "") continue;
    if (row.noText) {
      noText += 1;
      continue;
    }
    posts.push({ id: row.id, pageId, link: row.url });
  }
  return { posts, entries: rows.length, hasContent: Boolean(source.content), noText };
}

export type PostTextTarget = { id: string; pageId: string };

export type PostTextResult = {
  id: string;
  link: string;
  /** True when the row received the post's text; false when it already had text or none exists. */
  updated: boolean;
  /** True when the post on X has no text; the row carries the no-text tick. */
  noText?: boolean;
};

/**
 * Writes one post's real text into its Notion row. A row that already has text is left as it is;
 * a row whose title is only the author's @handle reads the words from X instead. A post without
 * words on X gets the `No text on X` tick so later scans skip it.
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
  if (row.noText) {
    return { id: row.id, link: row.url, updated: false, noText: true };
  }

  const tweet = await fetchPost(row.id);
  const text = String(tweet["text"] ?? "")
    .trim()
    .slice(0, POST_TEXT_LIMIT);
  if (!text) {
    const property = await ensureNoTextProperty(source);
    await notionFetch(`/pages/${target.pageId}`, {
      method: "PATCH",
      body: JSON.stringify({ properties: { [property]: { checkbox: true } } }),
    });
    return { id: row.id, link: row.url, updated: false, noText: true };
  }

  const property = await ensureContentProperty(source);
  const properties: Record<string, unknown> = { [property]: richTextProperty(text) };
  if (source.noText) properties[source.noText] = { checkbox: false };
  await notionFetch(`/pages/${target.pageId}`, {
    method: "PATCH",
    body: JSON.stringify({ properties }),
  });
  await forgetArchive();
  return { id: row.id, link: row.url, updated: true };
}
