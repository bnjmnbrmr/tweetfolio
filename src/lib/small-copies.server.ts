/**
 * The 1200px small copy for pictures that were published before it existed.
 *
 * Publishing from /admin writes a small copy beside every new picture, but rows created earlier
 * carry only their one hosted file — and a phone then has to download the full-width picture for
 * a card a third of the screen wide. This module fills that gap without asking X again and without
 * touching the main files:
 *
 *   1. a scan reads Notion and names the posts whose pictures have no `small` yet (nothing else);
 *   2. one post at a time, the picture's hosted file is read from GitHub, a 1200px WebP is made
 *      from it (Cloudflare Images on the deployment, or Bun.Image in the one-time script), and
 *      the new file is committed beside the photo with the same position prefix;
 *   3. the row's `Preview` text is patched in place with the new `small` URL; the stored archive
 *      is dropped so the next page load already offers the smaller file.
 *
 * The small file is kept only when it is actually smaller than the main file; a picture that is
 * already narrow enough is skipped and reported. A failure on one picture leaves the others of
 * the post alone, files go up before the row names them, and a retry reuses a small file that is
 * already in the repository instead of committing a second one.
 */
import { encodeImage, fetchEncodedImage, imagesBinding, type Encoded } from "./compress.server";
import { commitMedia, filesUnder, type MediaBlob } from "./github-commit.server";
import {
  MEDIA_ROOT,
  mediaCdnUrl,
  mediaFile,
  mediaFingerprint,
  mediaPathFromUrl,
  mediaRawUrl,
} from "./media-path";
import { NOTION, NOTION_VERSION } from "./notion-source.server";
import { serializePreview, type Preview, type PreviewMedia } from "./preview-record";
import {
  dataSource,
  PREVIEW_CHAR_LIMIT,
  richTextProperty,
  type DataSource,
} from "./publish.server";
import { IMAGE_SMALL_WIDTH } from "./responsive";
import { forgetArchive, rowFromPage } from "./tweets.server";

const TIMEOUT_MS = 60_000;
const PAGE_SIZE = 100;
/** Twenty pages of a hundred rows: far past a curated archive, and a stop rather than a hang. */
const MAX_PAGES = 20;

type NotionPage = { id?: string; properties?: Record<string, Record<string, unknown>> };

type NotionAnswer = NotionPage & {
  results?: NotionPage[];
  has_more?: boolean;
  next_cursor?: string | null;
};

async function notion(path: string, init: RequestInit = {}): Promise<NotionAnswer> {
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

type HostedRow = { pageId: string; row: NonNullable<ReturnType<typeof rowFromPage>> };

/** Every row of the data source that names a post, with its Notion page id. */
async function hostedRows(source: DataSource): Promise<HostedRow[]> {
  const rows: HostedRow[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const body: Record<string, unknown> = { page_size: PAGE_SIZE };
    if (cursor) body["start_cursor"] = cursor;
    const answer = await notion(`/data_sources/${source.id}/query`, {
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

/** The 4:3 size `parsePreview` gives a picture whose stored record never named one. */
const UNKNOWN_PHOTO_SIZE = { width: 4, height: 3 };

/**
 * The indexes of pictures that have no small copy yet, live in our own repository, and can be
 * wider than 1200px. A picture whose stored width is known and already at or below 1200px needs no
 * second file: the pipeline never enlarges a picture, so its main file is already the small one.
 * Leaving those out is what lets a scan come back empty on an archive that still has narrow art.
 */
export function missingSmallCopies(preview: Preview): number[] {
  const indexes: number[] = [];
  preview.items.forEach((item, index) => {
    if (item.type !== "photo" || item.small) return;
    if (!mediaPathFromUrl(item.src)) return;
    const widthKnown = !(
      item.width === UNKNOWN_PHOTO_SIZE.width && item.height === UNKNOWN_PHOTO_SIZE.height
    );
    if (widthKnown && item.width <= IMAGE_SMALL_WIDTH) return;
    indexes.push(index);
  });
  return indexes;
}

export type SmallPost = { id: string; pageId: string; link: string; photos: number };

export type SmallScan = {
  /** The posts (rows) with at least one picture missing its small copy. */
  posts: SmallPost[];
  /** Pictures across those posts. */
  photos: number;
  /** Post rows the scan compared against, so a surprising answer can be read in context. */
  entries: number;
};

/** What still lacks a small copy. Reads Notion only; touches nothing. */
export async function scanSmallCopies(): Promise<SmallScan> {
  const source = await dataSource();
  const rows = await hostedRows(source);
  const posts: SmallPost[] = [];
  let photos = 0;
  for (const { pageId, row } of rows) {
    if (!row.preview) continue;
    const missing = missingSmallCopies(row.preview).length;
    if (missing === 0) continue;
    posts.push({ id: row.id, pageId, link: row.url, photos: missing });
    photos += missing;
  }
  return { posts, photos, entries: rows.length };
}

/**
 * Makes the 1200px copy of one hosted picture, or answers null when the copy would not be smaller
 * than the main file. Throws when the picture cannot be transformed at all.
 */
export type SmallEncoder = (mainPath: string) => Promise<Encoded | null>;

/** The width and height of a WebP file from its header, for checking that a copy was resized. */
export function webpSize(bytes: Uint8Array): { width: number; height: number } | null {
  const tag = (start: number) =>
    String.fromCharCode(
      bytes[start] ?? 0,
      bytes[start + 1] ?? 0,
      bytes[start + 2] ?? 0,
      bytes[start + 3] ?? 0,
    );
  if (bytes.length < 30 || tag(0) !== "RIFF" || tag(8) !== "WEBP") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunk = tag(12);
  if (chunk === "VP8 ") {
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  }
  if (chunk === "VP8L") {
    if (bytes[20] !== 0x2f) return null;
    const bits = view.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8X") {
    const width = (bytes[24] ?? 0) | ((bytes[25] ?? 0) << 8) | ((bytes[26] ?? 0) << 16);
    const height = (bytes[27] ?? 0) | ((bytes[28] ?? 0) << 8) | ((bytes[29] ?? 0) << 16);
    return { width: width + 1, height: height + 1 };
  }
  return null;
}

/** A hosted file's bytes, read from raw GitHub rather than jsDelivr. */
export async function readHostedFile(mainPath: string): Promise<Uint8Array> {
  const response = await fetch(mediaRawUrl(mainPath), {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for the picture.`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length === 0) throw new Error("GitHub answered with an empty file.");
  return bytes;
}

/**
 * The encoder the deployment uses: Cloudflare Images, through the `IMAGES` binding where a Worker
 * has one or the outbound fetch's `cf.image` options on Pages — the same route publishing takes,
 * so a deployment only ever asks the one way it is set up for.
 *
 * The source is our own hosted file, so no request goes to X. The answer is checked against the
 * main file: it has to be a WebP no wider than 1200px and smaller than the main file. If the
 * service hands back the full width (or anything wider than 1200px), the transformation did not
 * happen: on Pages the next address is tried, and when none resizes it that is a failure with a
 * reason instead of a copy to store. A binding answer that is not smaller is a skip.
 */
export async function encodeSmallInCloudflare(mainPath: string): Promise<Encoded | null> {
  const main = await readHostedFile(mainPath);

  /* "retry" means the service answered with something that is not a 1200px WebP; null means the
   * copy came out at the same size or larger, which is a real skip. */
  const verdict = (small: Encoded): Encoded | null | "retry" => {
    const size = webpSize(small.bytes);
    if (size === null || size.width > IMAGE_SMALL_WIDTH) return "retry";
    return small.bytes.length < main.length ? small : null;
  };

  if (imagesBinding()) {
    const direct = await encodeImage({ bytes: main, type: "image/webp" }, IMAGE_SMALL_WIDTH);
    if (!direct) return null;
    const result = verdict(direct);
    if (result === "retry") {
      throw new Error("Cloudflare Images returned a WebP that was not resized to 1200px.");
    }
    return result;
  }

  for (const url of [mediaRawUrl(mainPath), mediaCdnUrl(mainPath)]) {
    const small = await fetchEncodedImage(url, IMAGE_SMALL_WIDTH);
    if (!small) continue;
    const result = verdict(small);
    if (result !== "retry") return result;
  }
  throw new Error("Cloudflare Images did not return a resized WebP copy of the picture.");
}

export type SmallTarget = { id: string; pageId: string };

export type SmallFailure = { picture: number; reason: string };

export type SmallResult = {
  id: string;
  link: string;
  /** New small files committed to the repository. */
  made: number;
  /** Small files that were already in the repository and are now named by the row. */
  reused: number;
  /** Pictures whose copy would not be smaller than their main file. */
  skipped: number;
  /** Pictures that could not be transformed, with the reason each. */
  failed: SmallFailure[];
  commits: number;
  /** True when the row's Preview text was patched. */
  updated: boolean;
};

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A small file already committed for this folder and position, from an earlier or partial run. */
function existingSmall(
  paths: string[],
  folder: string,
  position: number | undefined,
): string | null {
  const prefix = position === undefined ? "small-" : `${position}-small-`;
  const pattern = new RegExp(
    `^${escapeRegExp(folder)}/${escapeRegExp(prefix)}[0-9a-f]{8}\\.[a-z0-9]+$`,
  );
  return paths.find((path) => pattern.test(path)) ?? null;
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Adds the missing small copies to one post's row. Files are committed before the row is patched;
 * a failure on one picture is reported in `failed` and does not stop the other pictures, while a
 * failure to read or write Notion or GitHub throws so the caller can show it.
 */
export async function fillSmallCopies(
  target: SmallTarget,
  makeSmall: SmallEncoder = encodeSmallInCloudflare,
): Promise<SmallResult> {
  const source = await dataSource();
  const page = await notion(`/pages/${target.pageId}`);
  const row = rowFromPage(page);
  if (!row) throw new Error("That Notion row is gone or no longer names a post. Scan again.");
  if (row.id !== target.id) {
    throw new Error("That Notion row belongs to a different post now. Scan again.");
  }
  if (!row.preview) throw new Error("That row has no card record to add small copies to.");
  const preview = row.preview;
  const missing = missingSmallCopies(preview);
  if (missing.length === 0) {
    return {
      id: row.id,
      link: row.url,
      made: 0,
      reused: 0,
      skipped: 0,
      failed: [],
      commits: 0,
      updated: false,
    };
  }

  const onBranch = await filesUnder(`${MEDIA_ROOT}/`);
  const present = new Set(onBranch);
  const additions = new Map<number, string>();
  const files: MediaBlob[] = [];
  const failed: SmallFailure[] = [];
  let reused = 0;
  let skipped = 0;

  for (const index of missing) {
    const item = preview.items[index] as PreviewMedia;
    const mainPath = mediaPathFromUrl(item.src) as string;
    const folder = mainPath.slice(0, mainPath.lastIndexOf("/"));
    const position = preview.items.length > 1 ? index + 1 : undefined;

    const already = existingSmall(onBranch, folder, position);
    if (already) {
      additions.set(index, mediaCdnUrl(already));
      reused += 1;
      continue;
    }

    let encoded: Encoded | null;
    try {
      encoded = await makeSmall(mainPath);
    } catch (error) {
      failed.push({ picture: index + 1, reason: reasonOf(error) });
      continue;
    }
    if (!encoded) {
      skipped += 1;
      continue;
    }
    const fingerprint = await mediaFingerprint(encoded.bytes);
    const path = mediaFile(folder, "small", fingerprint, encoded.extension, position);
    if (present.has(path)) {
      additions.set(index, mediaCdnUrl(path));
      reused += 1;
      continue;
    }
    present.add(path);
    files.push({ path, bytes: encoded.bytes });
    additions.set(index, mediaCdnUrl(path));
  }

  if (additions.size === 0) {
    return {
      id: row.id,
      link: row.url,
      made: 0,
      reused,
      skipped,
      failed,
      commits: 0,
      updated: false,
    };
  }

  const updated: Preview = {
    ...preview,
    items: preview.items.map((item, index) => {
      const small = additions.get(index);
      return small ? { ...item, small } : item;
    }),
  };
  /* Notion's ceiling is checked on the whole record, without dropping the avatar or the small
   * copies as publishing does: a backfill that quietly left something out would be worse than one
   * that stops and says why. */
  const record = serializePreview(updated);
  if (record.length > PREVIEW_CHAR_LIMIT) {
    throw new Error(
      `The card's record would be ${record.length} characters with the small copies; Notion keeps ${PREVIEW_CHAR_LIMIT} in the Preview property. Nothing was changed.`,
    );
  }

  const commits = await commitMedia(files, `Add small copies for ${row.url}`);
  await notion(`/pages/${target.pageId}`, {
    method: "PATCH",
    body: JSON.stringify({
      properties: { [source.preview as string]: richTextProperty(record) },
    }),
  });
  await forgetArchive();
  return {
    id: row.id,
    link: row.url,
    made: files.length,
    reused,
    skipped,
    failed,
    commits,
    updated: true,
  };
}
