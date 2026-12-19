/**
 * One Twitter link in, one published card out — every picture or clip the post carries.
 *
 * What happens when the owner pastes a link on /admin:
 *
 *   1. the public preview endpoint says what the post holds (one request);
 *   2. each picture or clip is downloaded once, so the reader never asks X's CDN for it;
 *   3. the files are committed under `media/<author>/<post>/` (src/lib/media-path.ts) and served
 *      from jsDelivr — a URL that is ours, that survives the post being deleted on X, and that no
 *      third party can rate-limit. A carousel's files land in one commit, or in as many packages as
 *      the size budget needs (src/lib/github-commit.server.ts);
 *   4. the row is created in Notion with those URLs inside its `Preview` column.
 *
 * From then on the site draws the card from the row and makes no request to anyone. That is what
 * lets the archive hold hundreds of posts on a free plan.
 *
 * Size: a picture is re-encoded on the way in (src/lib/compress.server.ts: width capped at 1600,
 * WebP at quality 82) through Cloudflare Images — the binding where a Worker has one, the image
 * service on the outbound fetch where Pages is the host — and only falls back to X's `large` variant
 * when neither answered. Each picture also gets a 1200px copy for cards on narrow screens, so a
 * phone picks the smaller file. Either way the bytes are transformed once, here, and the site
 * serves plain files afterwards. A clip cannot be re-encoded at all — a Worker has no video
 * encoder — so the format that arrives is the format that ships, and one above jsDelivr's 20 MB
 * ceiling is reported back with its size instead of being half-published.
 *
 * Publishing a link that is already in the data source refreshes that row in place: a second row
 * for the same post would draw the card twice, and a failed preview could otherwise never be
 * repaired. Rows that duplicate it (left by the old create-always publish) are moved to Notion's
 * trash, and old files the new card no longer points at are removed afterwards.
 */
import { filesOfPost } from "./cleanup.server";
import { encodeImage, fetchEncodedImage, imagesBinding, type Encoded } from "./compress.server";
import { commitMedia, filesUnder, removePaths, type MediaBlob } from "./github-commit.server";
import { MEDIA_ROOT, mediaCdnUrl, mediaFile, mediaFingerprint, mediaFolder } from "./media-path";
import { IMAGE_SMALL_WIDTH } from "./responsive";
// The wall is a cached copy of Notion; publishing has to invalidate it or the new card waits.
import { forgetArchive, rowFromPage } from "./tweets.server";
import { CONTENT_PROP_RE, NO_TEXT_PROP_RE, PREVIEW_PROP_RE } from "./notion-props";
import { dataSourceId, NOTION, NOTION_VERSION } from "./notion-source.server";
import { previewFromTweet, serializePreview, type Preview } from "./preview-record";
import { statusId } from "./tweet-link";

const FX = "https://api.fxtwitter.com/status/";
/** What the preview endpoint sees as the caller. It answers 401 to a request without a name. */
const USER_AGENT = "tweetfolio/1.0 (+https://tweetfolio.fyi)";
const MAX_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 60_000;

export type Published = {
  id: string;
  link: string;
  /** How many pictures or clips the card holds; more than one is a carousel. */
  items: number;
  files: string[];
  /** How many commits the files took: more than one when the post had to be split into packages. */
  commits: number;
  pageId: string;
  /** True when an existing row was refreshed instead of a new one being created. */
  updated: boolean;
  /** Duplicate rows for the same post that were moved to Notion's trash. */
  duplicatesRemoved: number;
  /** Old files the refreshed card no longer points at and that were removed. */
  replaced: number;
};

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

/**
 * Which of X's own variants of the same upload to download.
 *
 * With an Images binding the bytes are re-encoded anyway, so the original is the better input: it is
 * the one worth downscaling from. Without one, the `large` variant is the only thing that saves
 * size, because nothing afterwards will.
 */
export function sourceVariant(url: string, reencode: boolean): string {
  if (!url.includes("pbs.twimg.com")) return url;
  const name = reencode ? "orig" : "large";
  return /([?&])name=[^&]+/.test(url) ? url.replace(/([?&])name=[^&]+/, `$1name=${name}`) : url;
}

/**
 * The post as the preview endpoint reports it.
 *
 * The endpoint answers `401` to a request that arrives without a `User-Agent`, which is exactly what
 * a Worker's `fetch` sends unless told otherwise — the header is how the API tells an app from a
 * scraper. It is set here rather than relied on, and the failure names the body so the next refusal
 * is readable instead of just "401".
 */
export async function fetchPost(id: string): Promise<Record<string, unknown>> {
  const response = await fetch(`${FX}${id}`, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(
      `the preview endpoint answered ${response.status}: ${(await response.text()).slice(0, 200)}`,
    );
  }
  const payload = (await response.json()) as { tweet?: Record<string, unknown> };
  if (!payload.tweet) throw new Error("the post could not be read");
  return payload.tweet;
}

/** The file and its type, after the size ceilings have had their say. */
async function download(
  url: string,
): Promise<{ bytes: Uint8Array; extension: string; type: string }> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`the media answered ${response.status}`);
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) {
    throw new Error(
      `a file is ${(declared / 1048576).toFixed(1)} MB; jsDelivr takes at most 20 MB`,
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_BYTES) {
    throw new Error(
      `a file is ${(bytes.length / 1048576).toFixed(1)} MB; jsDelivr takes at most 20 MB`,
    );
  }
  const type =
    (response.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const extension = EXTENSIONS[type];
  if (!extension) throw new Error(`a file is ${type || "of no known type"}, which is not hostable`);
  return { bytes, extension, type };
}

/** A property as the data source schema describes it: its type, and the options a select holds. */
type SchemaProperty = {
  type?: string;
  select?: { options?: { name?: string }[] };
  multi_select?: { options?: { name?: string }[] };
};

/** The few fields of a Notion answer this module reads; the API sends far more. */
type NotionAnswer = {
  id?: string;
  results?: {
    id?: string;
    properties?: Record<string, { type?: unknown; url?: unknown; rich_text?: unknown[] }>;
  }[];
  has_more?: boolean;
  next_cursor?: string | null;
  properties?: Record<string, SchemaProperty>;
};

async function notion(path: string, init: RequestInit = {}): Promise<NotionAnswer> {
  const response = await fetch(`${NOTION}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${env("NOTION_API_KEY")}`,
      "notion-version": NOTION_VERSION,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Notion answered ${response.status}: ${body.slice(0, 300)}`);
  return body ? JSON.parse(body) : {};
}

export type DataSource = {
  id: string;
  title?: string | undefined;
  link?: string | undefined;
  preview?: string | undefined;
  /** A content/text/post column, when the database has one: where the post's words are kept. */
  content?: string | undefined;
  /** A checkbox column, when the database has one: ticked for a post that has no words on X. */
  noText?: string | undefined;
  category?: string | undefined;
  tags?: string | undefined;
  /** The "Added date" column, preferred by name; any date column otherwise. */
  date?: string | undefined;
  /** What the curator may choose in /admin — the options the schema actually offers. */
  options: { categories: string[]; tags: string[] };
};

/** The data source plus the three columns the pipeline writes into, found by type. */
export async function dataSource(): Promise<DataSource> {
  // The configured id may be the database a Notion URL carries; only its data source can be read.
  const id = await dataSourceId();
  const schema = await notion(`/data_sources/${id}`);
  const properties = (schema.properties ?? {}) as Record<string, SchemaProperty>;
  const ofType = (type: string) =>
    Object.entries(properties).find(([, value]) => value.type === type)?.[0];
  const named = Object.entries(properties).find(
    ([key, value]) => PREVIEW_PROP_RE.test(key.trim()) && value.type === "rich_text",
  )?.[0];
  const category = ofType("select");
  const tags = ofType("multi_select");
  const optionsOf = (name: string | undefined, kind: "select" | "multi_select"): string[] => {
    if (!name) return [];
    const options = (properties[name]?.[kind]?.options ?? []).map((option) => option.name);
    return options.filter((option): option is string => Boolean(option));
  };
  /* The archive keeps the post's words where a content column exists; the pipeline writes the
   * same column, so a row published today is searchable like the ones before it. */
  const content = Object.entries(properties).find(
    ([key, value]) =>
      value.type === "rich_text" &&
      CONTENT_PROP_RE.test(key.trim()) &&
      !PREVIEW_PROP_RE.test(key.trim()),
  )?.[0];
  const noText = Object.entries(properties).find(
    ([key, value]) => value.type === "checkbox" && NO_TEXT_PROP_RE.test(key.trim()),
  )?.[0];
  const source: DataSource = {
    id,
    title: ofType("title"),
    link: ofType("url"),
    preview: named,
    content,
    noText,
    category,
    tags,
    // "Added date" when the database names it that; the first date column otherwise.
    date:
      Object.keys(properties).find(
        (name) => properties[name]?.type === "date" && /added/i.test(name),
      ) ?? ofType("date"),
    options: { categories: optionsOf(category, "select"), tags: optionsOf(tags, "multi_select") },
  };
  if (!source.title)
    throw new Error("The data source has no title property, so a row cannot be named.");
  if (!source.link)
    throw new Error("The data source has no URL property to keep the post link in.");
  if (!source.preview) {
    throw new Error(
      `Add a text property named "Preview" to the data source; that is where the card is kept.`,
    );
  }
  return source;
}

/** The rich-text column the words live in. */
export const CONTENT_COLUMN_NAME = "Content";

/**
 * Adds one property to the data source schema when the column is missing, or returns the existing
 * column's name. A schema refusal is wrapped with what to add by hand, because the owner can
 * always repair the column in Notion when the integration may not change the database.
 */
async function addProperty(
  source: DataSource,
  existing: string | undefined,
  column: string,
  definition: Record<string, unknown>,
  what: string,
  fix: string,
): Promise<string> {
  if (existing) return existing;
  try {
    await notion(`/data_sources/${source.id}`, {
      method: "PATCH",
      body: JSON.stringify({ properties: { [column]: definition } }),
    });
  } catch (error) {
    throw new Error(
      `Could not add ${what} to the Notion data source (${
        error instanceof Error ? error.message : String(error)
      }). ${fix}`,
    );
  }
  return column;
}

/**
 * The name of the content column, adding a `Content` rich-text property when the data source has
 * none. New rows put the author's handle in the title; without a content column their words
 * would have nowhere to go and the search and card descriptions would have no words to read.
 */
export async function ensureContentProperty(source: DataSource): Promise<string> {
  return addProperty(
    source,
    source.content,
    CONTENT_COLUMN_NAME,
    { rich_text: {} },
    "a Content column",
    'Add a rich-text column named "Content" in Notion, or let the integration update the database.',
  );
}

/** The checkbox column that marks a post with no words on X, so the text scan can skip it. */
export const NO_TEXT_COLUMN_NAME = "No text on X";

/**
 * The name of the no-text checkbox, adding a `No text on X` checkbox when the data source has
 * none. A post can be only pictures or clips, with nothing to write into its Content column;
 * ticking this box records that the post has no text, so the scan treats it as done instead of
 * asking again on every run.
 */
export async function ensureNoTextProperty(source: DataSource): Promise<string> {
  return addProperty(
    source,
    source.noText,
    NO_TEXT_COLUMN_NAME,
    { checkbox: {} },
    'a "No text on X" checkbox',
    'Add a checkbox column named "No text on X" in Notion, or let the integration update the database.',
  );
}

export type OptionKind = "category" | "tag";

/**
 * The option as it will be stored: trimmed, inner runs of spaces collapsed, matched against the
 * schema without regard to case. Notion matches option names the same way, so adding a duplicate
 * would silently reuse the old one; `created` says which happened, so the page can stay honest.
 */
export function planOption(existing: string[], raw: string): { name: string; created: boolean } {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("Give the new option a name.");
  if (name.length > 100) throw new Error("Notion keeps an option name to 100 characters.");
  const match = existing.find((option) => option.toLowerCase() === name.toLowerCase());
  return { name: match ?? name, created: !match };
}

/**
 * Adds a category or tag to the data source itself, so the next publish can write it.
 *
 * Notion wants the complete option list on a schema update — an option left out is removed — so
 * every existing name goes back with the new one appended. Names alone are enough: Notion matches
 * them case-insensitively and keeps the option's id and colour.
 */
export async function addOption(
  kind: OptionKind,
  raw: string,
): Promise<{ options: string[]; option: string; created: boolean }> {
  const source = await dataSource();
  const property = kind === "category" ? source.category : source.tags;
  if (!property) {
    throw new Error(
      kind === "category"
        ? "The data source has no select property for categories."
        : "The data source has no multi-select property for tags.",
    );
  }
  const schema = await notion(`/data_sources/${source.id}`);
  const key = kind === "category" ? "select" : "multi_select";
  const options = (schema.properties?.[property]?.[key]?.options ?? [])
    .map((option) => option.name)
    .filter((name): name is string => Boolean(name));
  const plan = planOption(options, raw);
  if (!plan.created) return { options, option: plan.name, created: false };
  await notion(`/data_sources/${source.id}`, {
    method: "PATCH",
    body: JSON.stringify({
      properties: {
        [property]: {
          [key]: { options: [...options, plan.name].map((name) => ({ name })) },
        },
      },
    }),
  });
  return { options: [...options, plan.name], option: plan.name, created: true };
}

/**
 * The parent a new row is created under.
 *
 * Since API version 2025-09-03 a database is only the container: rows belong to a data source, so
 * the parent names the source and nothing else. Sending `database_id` beside `data_source_id` —
 * which this module used to do — makes Notion validate the database branch and refuse the request
 * outright: `validation_error: body.parent.type should be "database_id" or undefined, instead was
 * "data_source_id"`. The database is still where the data source lives; the row does not name it.
 */
export function pageParent(dataSourceId: string) {
  return { type: "data_source_id" as const, data_source_id: dataSourceId };
}

/** A picture as it is hosted: the main file and, when it is worth having, the small copy. */
type PictureFiles = { main: Encoded; small: Encoded | null };

/** A small copy is only kept when it is actually smaller than the main file; a tiny source skips it. */
function smaller(main: Encoded, small: Encoded | null): Encoded | null {
  return small && small.bytes.length < main.bytes.length ? small : null;
}

/**
 * A picture, re-encoded if anything here can do that, and otherwise exactly what X serves — plus
 * a 1200px copy for cards on narrow screens when the re-encode worked. The small copy is never
 * made from a fallback file: a file that was not re-encoded has no second size to ask for, so it
 * simply has no `small`.
 *
 * Three routes, in order of how much they save: the Images binding (Workers), the image service on
 * the outbound fetch (Pages, where the binding is not available), and X's own `large` variant when
 * neither answered. A post must publish either way, so every step falls through instead of failing.
 */
async function picture(source: string, reencode: boolean): Promise<PictureFiles> {
  if (reencode) {
    const raw = await download(sourceVariant(source, true));
    const main = await encodeImage({ bytes: raw.bytes, type: raw.type });
    if (main) {
      const small = await encodeImage({ bytes: raw.bytes, type: raw.type }, IMAGE_SMALL_WIDTH);
      return { main, small: smaller(main, small) };
    }
    return { main: { bytes: raw.bytes, extension: raw.extension }, small: null };
  }
  const main = await fetchEncodedImage(sourceVariant(source, true));
  if (main) {
    const small = await fetchEncodedImage(sourceVariant(source, true), IMAGE_SMALL_WIDTH);
    return { main, small: smaller(main, small) };
  }
  const raw = await download(sourceVariant(source, false));
  return { main: { bytes: raw.bytes, extension: raw.extension }, small: null };
}

/**
 * Resolves a link into a card whose files are hosted, without writing to Notion yet. The files come
 * back so the caller can land them in one commit, or a few; the preview's sources are already the CDN's.
 */
export async function resolvePreview(
  link: string,
): Promise<{ id: string; link: string; preview: Preview; text: string; files: MediaBlob[] }> {
  const id = statusId(link);
  if (!id) throw new Error("That is not a link to a post on X.");
  const payload = await fetchPost(id);
  const preview = previewFromTweet(payload);
  if (!preview) throw new Error("That post has no picture or clip, so there is no card to draw.");

  // One folder per author, one per post inside it: a designer with forty posts keeps forty
  // folders instead of forty files in one directory, and nothing can land on someone else's.
  const folder = mediaFolder(preview.authorHandle, id);
  const carousel = preview.items.length > 1;
  const files: MediaBlob[] = [];
  // Asked once: with an Images binding the picture is re-encoded on the way in, so the original is
  // the better download; without one, X's smaller variant is the only saving there is.
  const reencode = imagesBinding() !== null;

  const store = async (
    bytes: Uint8Array,
    extension: string,
    role: "photo" | "video" | "poster" | "small",
    position?: number,
  ) => {
    const fingerprint = await mediaFingerprint(bytes);
    const path = mediaFile(folder, role, fingerprint, extension, position);
    files.push({ path, bytes });
    return mediaCdnUrl(path);
  };

  for (const [index, item] of preview.items.entries()) {
    const position = carousel ? index + 1 : undefined;
    if (item.type === "photo") {
      const { main, small } = await picture(item.src, reencode);
      item.src = await store(main.bytes, main.extension, "photo", position);
      if (small) item.small = await store(small.bytes, small.extension, "small", position);
      continue;
    }
    const video = await download(item.src);
    item.src = await store(video.bytes, video.extension, "video");
    if (item.poster) {
      const poster = await download(item.poster);
      item.poster = await store(poster.bytes, poster.extension, "poster");
    }
  }

  const handle = preview.authorHandle;
  return {
    id,
    link: handle ? `https://x.com/${handle}/status/${id}` : link,
    preview,
    text: String(payload["text"] ?? ""),
    files,
  };
}

/**
 * How many characters of the card's record the `Preview` property may hold. Notion's own ceiling is
 * 2000 per rich-text value; staying below it leaves room for the value Notion wraps around it.
 */
export const PREVIEW_CHAR_LIMIT = 1900;

/**
 * The record as it goes into the row: whole, or not at all.
 *
 * The value is one JSON string, so a cut is not a smaller card — it parses as nothing, and the row
 * reads as degraded from then on with nothing saying why. It is therefore never truncated.
 *
 * A full carousel is what gets near the ceiling, and its length is mostly URLs. Fields a card can
 * live without are dropped in order before a post is refused: first the avatar, then the small
 * picture copies (the card then loads its one main file, like older rows), then both together.
 * Losing the face or the lighter file is smaller than losing the post.
 */
export function previewContent(preview: Preview): string {
  const full = serializePreview(preview);
  if (full.length <= PREVIEW_CHAR_LIMIT) return full;

  const withoutAvatar = serializePreview({ ...preview, avatar: null });
  if (withoutAvatar.length <= PREVIEW_CHAR_LIMIT) return withoutAvatar;

  const withoutSmall = serializePreview(smallTrimmed(preview));
  if (withoutSmall.length <= PREVIEW_CHAR_LIMIT) return withoutSmall;

  const lean = smallTrimmed({ ...preview, avatar: null });
  const leanLength = serializePreview(lean).length;
  if (leanLength <= PREVIEW_CHAR_LIMIT) return serializePreview(lean);

  throw new Error(
    `The card's record is ${full.length} characters (${withoutAvatar.length} without the avatar); Notion keeps ${PREVIEW_CHAR_LIMIT} in the Preview property. Nothing was committed or written.`,
  );
}

/** The same card with every small-copy reference removed. */
function smallTrimmed(preview: Preview): Preview {
  return {
    ...preview,
    items: preview.items.map((item) => {
      if (!item.small) return item;
      const { small: _small, ...rest } = item;
      return rest;
    }),
  };
}

export function richTextProperty(content: string): Record<string, unknown> {
  return { rich_text: [{ type: "text", text: { content } }] };
}

/** Notion keeps 2,000 characters in one rich-text value; staying below leaves room for its wrapper. */
export const POST_TEXT_LIMIT = 1900;

/** What the curator picked in /admin; nothing means the row says nothing about it. */
export type PublishChoices = { category?: string | undefined; tags?: string[] | undefined };

/** The row's name: the X handle, which is what a curator scans for. A post whose author could not
 *  be read falls back to its words rather than to an empty title. */
export function titleFor(handle: string, text: string): string {
  const clean = handle.trim().replace(/^@/, "");
  return clean ? `@${clean}` : text.trim().slice(0, POST_TEXT_LIMIT);
}

/**
 * The properties a new row is written with.
 *
 * The title holds the author's handle, not the post's text: rows are scanned by who made the post,
 * and a full post turns every title into a paragraph. The words are not dropped — where the data
 * source has a content/text/post column (the one the archive already prefers), they go there, so
 * the search and card descriptions keep working.
 *
 * Category and tags are the curator's pick in /admin, checked against the schema's own options so
 * a stale page cannot write a value the column no longer offers. The date is the day the row was
 * written, in UTC, because the archive's days are UTC days.
 */
export function rowProperties(input: {
  source: DataSource;
  handle: string;
  link: string;
  preview: string;
  text: string;
  choices?: PublishChoices;
  now?: Date;
  /** The date the existing row already carries, on a refresh: a date that is there stays put. */
  previousDate?: string | null;
}): Record<string, unknown> {
  const {
    source,
    handle,
    link,
    preview,
    text,
    choices = {},
    now = new Date(),
    previousDate = null,
  } = input;
  const properties: Record<string, unknown> = {
    [source.title as string]: {
      title: [{ type: "text", text: { content: titleFor(handle, text) } }],
    },
    [source.link as string]: { url: link },
    [source.preview as string]: richTextProperty(preview),
  };

  if (source.content) {
    const words = text.trim().slice(0, POST_TEXT_LIMIT);
    properties[source.content] = words ? richTextProperty(words) : { rich_text: [] };
  }
  if (source.noText) properties[source.noText] = { checkbox: text.trim() === "" };

  if (choices.category && source.category) {
    if (!source.options.categories.includes(choices.category)) {
      throw new Error(
        `"${choices.category}" is not a category of this data source; it offers ${
          source.options.categories.join(", ") || "none"
        }.`,
      );
    }
    properties[source.category] = { select: { name: choices.category } };
  }

  const tags = (choices.tags ?? []).filter((tag) => source.options.tags.includes(tag));
  if (source.tags && tags.length > 0) {
    properties[source.tags] = { multi_select: tags.map((name) => ({ name })) };
  }

  /* A refresh keeps the date the row was added: re-publishing an old post must not move it to the
   * top of "Newest first". A row without a date (one that predates /admin) gets today, as new rows do. */
  if (source.date && !(typeof previousDate === "string" && previousDate.trim() !== "")) {
    properties[source.date] = { date: { start: now.toISOString().slice(0, 10) } };
  }

  return properties;
}

export type NotionPage = { id?: string; properties?: Record<string, Record<string, unknown>> };

/**
 * Every row in the data source for one post id. The link column is read the same way the archive
 * reads it, so a link written in another spelling (twitter.com, extra parameters) is still
 * recognised as the same post. Rows for one post should be exactly one; when the old
 * create-always publish left more, all of them are returned so the refresh can keep the first
 * and trash the rest instead of leaving a duplicate card behind.
 */
export function existingPages(
  pages: NotionPage[],
  id: string,
): { pageId: string; date: string | null }[] {
  const found: { pageId: string; date: string | null }[] = [];
  const seen = new Set<string>();
  for (const page of pages) {
    if (!page.id || seen.has(page.id)) continue;
    const row = rowFromPage(page);
    if (row?.id !== id) continue;
    seen.add(page.id);
    found.push({ pageId: page.id, date: row.date });
  }
  return found;
}

/** Looks through the data source for every row of one post, page by page. */
async function findRows(
  source: DataSource,
  id: string,
): Promise<{ pageId: string; date: string | null }[]> {
  const found: { pageId: string; date: string | null }[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const body: Record<string, unknown> = { page_size: 100 };
    if (cursor) body["start_cursor"] = cursor;
    const answer = await notion(`/data_sources/${source.id}/query`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    for (const match of existingPages((answer.results ?? []) as unknown as NotionPage[], id)) {
      if (seen.has(match.pageId)) continue;
      seen.add(match.pageId);
      found.push(match);
    }
    if (!answer.has_more || !answer.next_cursor) break;
    cursor = answer.next_cursor;
  }
  return found;
}

/**
 * Creates the row the archive will read, or refreshes the row a link already has. The files are
 * committed before the row is written, never after. On a refresh, existing files with the same
 * name are not committed again, duplicate rows for the post are trashed, and files the new card
 * no longer points at are removed once the surviving row names its successors.
 */
export async function publish(link: string, choices: PublishChoices = {}): Promise<Published> {
  const id = statusId(link);
  if (!id) throw new Error("That is not a link to a post on X.");
  const source = await dataSource();
  /* Read before anything is downloaded: an existing row is refreshed in place. */
  const rows = await findRows(source, id);
  const existing = rows[0];
  const duplicates = rows.slice(1);
  const resolved = await resolvePreview(link);
  // Before the files go up: a record that cannot be stored must not leave media behind.
  const record = previewContent(resolved.preview);
  // The columns are ensured only after the link resolved, and before any file is committed, so a
  // schema refusal cannot leave media behind without a row that names it. A post with no words
  // gets the no-text tick, so a later text scan does not keep asking for words that do not exist.
  const hasWords = resolved.text.trim() !== "";
  const content = hasWords ? await ensureContentProperty(source) : source.content;
  const noText = hasWords ? source.noText : await ensureNoTextProperty(source);

  /* Which files of this post are already in the repository, so an unchanged picture is not
   * committed again and a replaced one can be removed once the row points at its successor. */
  const onBranch = existing ? await filesUnder(`${MEDIA_ROOT}/`) : [];
  const present = new Set(onBranch);
  const toCommit = resolved.files.filter((file) => !present.has(file.path));
  const commits = await commitMedia(
    toCommit,
    `${existing ? "Update" : "Add"} media for ${resolved.link}`,
  );

  const properties = rowProperties({
    source: { ...source, content, noText },
    handle: resolved.preview.authorHandle,
    link: resolved.link,
    preview: record,
    text: resolved.text,
    choices,
    ...(existing
      ? { previousDate: existing.date ?? duplicates.find((row) => row.date)?.date ?? null }
      : {}),
  });

  let pageId: string;
  if (existing) {
    await notion(`/pages/${existing.pageId}`, {
      method: "PATCH",
      body: JSON.stringify({ properties }),
    });
    pageId = existing.pageId;
  } else {
    const page = await notion("/pages", {
      method: "POST",
      body: JSON.stringify({ parent: pageParent(source.id), properties }),
    });
    // The row exists now; an answer without its id could not be filled or linked to later.
    if (!page.id) throw new Error("Notion created the row without an id.");
    pageId = page.id;
  }

  /* Duplicate rows left by the old create-always publish go to Notion's trash (the API has no
   * permanent delete). Each is checked on its own: one failure must not leave the rest standing. */
  let duplicatesRemoved = 0;
  let duplicatesLeft = 0;
  for (const row of duplicates) {
    try {
      await notion(`/pages/${row.pageId}`, {
        method: "PATCH",
        body: JSON.stringify({ archived: true }),
      });
      duplicatesRemoved += 1;
    } catch (error) {
      duplicatesLeft += 1;
      console.error("publish: could not remove a duplicate row", row.pageId, error);
    }
  }

  /* Files the refreshed card no longer points at: old fingerprints or an old author folder. The
   * row already names its new files, so a failure here leaves no broken card — only files a
   * later pass can remove. While a duplicate row still stands it may point at the old files, so
   * nothing is removed until every duplicate is gone. */
  const kept = new Set(resolved.files.map((file) => file.path));
  const replaced =
    existing && duplicatesLeft === 0
      ? filesOfPost(onBranch, id).paths.filter((path) => !kept.has(path))
      : [];
  if (replaced.length > 0) {
    try {
      await removePaths(replaced, `Remove replaced media for ${resolved.link}`);
    } catch (error) {
      console.error("publish: could not remove replaced media", error);
    }
  }

  await forgetArchive();
  return {
    id: resolved.id,
    link: resolved.link,
    items: resolved.preview.items.length,
    files: resolved.files.map((file) => file.path),
    commits,
    pageId,
    updated: Boolean(existing),
    duplicatesRemoved,
    replaced: replaced.length,
  };
}
