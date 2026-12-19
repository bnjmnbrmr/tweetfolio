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
