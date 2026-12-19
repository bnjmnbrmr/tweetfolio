/**
 * What one post's card is, once something else has resolved and hosted it.
 *
 * A post on X is not always one picture: it can carry up to four, and a clip comes with a
 * poster. All of them belong to the card — the wall shows a carousel — so the record holds a
 * list, in the order the author posted them, and every file in it is ours.
 *
 * The shape lives here because two sides write and read the same JSON: the publish pipeline that
 * stores it and the server that draws from it. Rows written before carousels existed hold a single
 * `media` object; that is still read, as a list of one, so an old row keeps its picture.
 *
 * A picture published after small copies arrived also carries `small`: the 1200px file the card
 * offers narrow screens through `srcset`. Rows from before it have no such field and load their
 * one file, which is why it is optional.
 */

export type PreviewMedia = {
  type: "photo" | "video";
  src: string;
  poster: string | null;
  width: number;
  height: number;
  /** A smaller copy of a photo, when the pipeline could make one. */
  small?: string;
};

export type Preview = {
  /** One entry per picture or clip, in the post's own order. Never empty. */
  items: PreviewMedia[];
  authorName: string;
  authorHandle: string;
  avatar: string | null;
  date: string | null;
};

/** X allows four attachments on a post; the endpoint never reports more, but this is the cap. */
export const MAX_ITEMS = 4;

/* The ratio a card falls back to when the source does not say. X is mostly 4:3 photos and 16:9
 * clips, and a card with the wrong ratio still draws; a card with 0 is a hole in the wall. */
const PHOTO_RATIO = { width: 4, height: 3 };
const VIDEO_RATIO = { width: 16, height: 9 };

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const optional = (value: unknown): string | null =>
  typeof value === "string" && value ? value : null;

/** A JSON object from the payload or the column: anything else reads as an empty one. */
type Json = Record<string, unknown>;
const record = (value: unknown): Json =>
  value && typeof value === "object" ? (value as Json) : {};

function size(value: unknown, fallback: number): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function photoItem(photo: Json): PreviewMedia {
  return {
    type: "photo",
    src: text(photo["url"]),
    poster: null,
    width: size(photo["width"], PHOTO_RATIO.width),
    height: size(photo["height"], PHOTO_RATIO.height),
  };
}

function videoItem(video: Json): PreviewMedia {
  return {
    type: "video",
    src: text(video["url"]),
    poster: optional(video["thumbnail_url"]),
    width: size(video["width"], VIDEO_RATIO.width),
    height: size(video["height"], VIDEO_RATIO.height),
  };
}

/** One fxtwitter payload as the row keeps it, or null when the post carries nothing to show. */
export function previewFromTweet(tweet: Json): Preview | null {
  const media = record(tweet["media"]);
  const videos = Array.isArray(media["videos"]) ? media["videos"] : [];
  const photos = Array.isArray(media["photos"]) ? media["photos"] : [];

  // A clip and pictures never share a post on X, so the list is one or the other.
  const items = (
    videos.length
      ? [videoItem(record(videos[0]))]
      : photos.slice(0, MAX_ITEMS).map((photo) => photoItem(record(photo)))
  ).filter((item) => item.src !== "");
  if (items.length === 0) return null;
  const created = tweet["created_timestamp"];
  const author = record(tweet["author"]);
  return {
    items,
    authorName: text(author["name"]),
    authorHandle: text(author["screen_name"]),
    avatar: optional(author["avatar_url"]),
    date: typeof created === "number" ? new Date(created * 1000).toISOString() : null,
  };
}

function asItem(value: unknown): PreviewMedia | null {
  if (!value || typeof value !== "object") return null;
  const media = record(value);
  const type = media["type"];
  if (type !== "photo" && type !== "video") return null;
  const src = text(media["src"]);
  if (!src) return null;
  const ratio = type === "video" ? VIDEO_RATIO : PHOTO_RATIO;
  const small = type === "photo" ? optional(media["small"]) : null;
  return {
    type,
    src,
    poster: type === "video" ? optional(media["poster"]) : null,
    ...(small ? { small } : {}),
    width: size(media["width"], ratio.width),
    height: size(media["height"], ratio.height),
  };
}

/** The stored JSON back into a card. Garbage in the column is a row without one, not a crash. */
export function parsePreview(raw: string): Preview | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const card = record(parsed);
  // `items` is the current shape; `media` is a row written before carousels, a list of one.
  const rawItems = Array.isArray(card["items"])
    ? card["items"]
    : card["media"]
      ? [card["media"]]
      : [];
  const items = rawItems.map(asItem).filter((item): item is PreviewMedia => item !== null);
  if (items.length === 0) return null;
  return {
    items,
    authorName: text(card["authorName"]),
    authorHandle: text(card["authorHandle"]),
    avatar: optional(card["avatar"]),
    date: optional(card["date"]),
  };
}

/** The value the row keeps. One JSON string, because six columns would drift apart. */
export function serializePreview(preview: Preview): string {
  return JSON.stringify(preview);
}
