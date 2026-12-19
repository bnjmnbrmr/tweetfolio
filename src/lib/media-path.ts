/**
 * Where a post's media lives in the repository.
 *
 * One folder per author, one per post inside it:
 *
 *     media/studio/1893456789012345678/1-photo-9f2c1a4b.webp
 *     media/studio/1893456789012345678/1-small-31ac9d02.webp
 *     media/studio/1893456789012345678/2-photo-77de01c3.webp
 *     media/studio/1893999999999999999/video-0ab12c3d.mp4
 *     media/studio/1893999999999999999/poster-0ab12c3d.jpg
 *
 * The archive is curated by person as much as by post — the same designer turns up again and
 * again — so the author is the first axis, not an afterthought in a filename. Everything below it
 * is per post and per file, which means an author can have any number of posts, a post can hold a
 * carousel of pictures or a clip with its poster, and no two posts can ever overwrite each other.
 * Carousel pictures are numbered in the order the author posted them, so the folder reads in the
 * same order as the card. A picture's small copy sits beside it under the same number.
 *
 * The fingerprint is a hash of the file's first bytes: re-publishing a post whose media changed
 * writes a new name instead of silently replacing a picture another row may still point at, and a
 * name that never existed cannot be stale in jsDelivr's cache.
 */

export const MEDIA_ROOT = "media";

/** The repository and branch that hold `media/`, and the two ways to read a file: jsDelivr for
 *  the site, raw GitHub for a server that needs the bytes themselves. */
export const MEDIA_REPO = "thisisbremlo/tweetfolio";
export const MEDIA_BRANCH = "main";
export const MEDIA_CDN_BASE = `https://cdn.jsdelivr.net/gh/${MEDIA_REPO}@${MEDIA_BRANCH}`;
export const MEDIA_RAW_BASE = `https://raw.githubusercontent.com/${MEDIA_REPO}/${MEDIA_BRANCH}`;

export const mediaCdnUrl = (path: string) => `${MEDIA_CDN_BASE}/${path}`;
export const mediaRawUrl = (path: string) => `${MEDIA_RAW_BASE}/${path}`;

/**
 * The repository path behind one of our media URLs, or null for any other address. A query or a
 * fragment is ignored; a path that is not under `media/` or tries to walk out of it is refused,
 * because the backfill builds new file names from what this returns.
 */
export function mediaPathFromUrl(url: string): string | null {
  const prefix = `${MEDIA_CDN_BASE}/`;
  if (!url.startsWith(prefix)) return null;
  const path = url.slice(prefix.length).split(/[?#]/)[0] ?? "";
  if (!path.startsWith(`${MEDIA_ROOT}/`)) return null;
  const parts = path.split("/");
  if (parts.length < 4) return null;
  if (parts.some((part) => part === "" || part === "." || part === "..")) return null;
  return path;
}

/**
 * The short fingerprint a hosted file's name carries: the first four bytes of the SHA-256 of the
 * file's first 64 KiB, in hex. The same bytes always name the same file, so a retry finds the
 * file it already committed instead of adding a second copy.
 */
export async function mediaFingerprint(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes.slice(0, 65536));
  return [...new Uint8Array(digest)]
    .slice(0, 4)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** A handle as a directory name: lower case, nothing a filesystem or a URL would argue with. */
export function authorSlug(handle: string): string {
  const slug = handle
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "");
  return slug || "unknown";
}

/** The folder one post's files belong in. */
export function mediaFolder(handle: string, id: string): string {
  return `${MEDIA_ROOT}/${authorSlug(handle)}/${id}`;
}

/**
 * The file inside that folder. A picture in a carousel carries its position (`1-photo`), a clip
 * and its poster do not need one — a post never holds both a clip and pictures.
 */
export function mediaFile(
  folder: string,
  role: "photo" | "video" | "poster" | "small",
  fingerprint: string,
  extension: string,
  position?: number,
): string {
  const name = position === undefined ? role : `${position}-${role}`;
  return `${folder}/${name}-${fingerprint}.${extension}`;
}
