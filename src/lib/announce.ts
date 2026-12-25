/**
 * The X announcement for a freshly published batch.
 *
 * A batch can hold twenty posts, but tagging twenty authors reads as spam and blows the
 * 280-character limit, so the announcement names only the six authors with the most
 * followers — they are the ones whose repost would actually carry the archive somewhere —
 * and folds the rest into "+ N more". The link never goes in the main post (X buries
 * posts with outbound links); it rides in the reply, and the main post says "tweetfolio"
 * without the .fyi for the same reason.
 *
 * `scripts/announce.ts` is the terminal front end: hand it the batch's post links and it
 * looks up follower counts and prints the draft. Nothing here posts anything; the draft
 * is shown to the owner first, every time.
 */

export interface BatchAuthor {
  handle: string;
  followers: number;
}

export interface Announcement {
  main: string;
  reply: string;
}

/** How many authors get tagged. Six fits one line of mentions under the limit. */
export const MAX_MENTIONS = 6;

/** The account has no Plus, so the plain limit is the one that counts. */
export const X_LIMIT = 280;

/**
 * The batch's authors, one entry per handle, biggest audience first. An author with two
 * posts in the batch appears once, with the larger of the two follower counts (they can
 * differ by a few between lookups). Ties break by handle so the draft is deterministic.
 */
export function rankAuthors(authors: BatchAuthor[]): BatchAuthor[] {
  const byHandle = new Map<string, BatchAuthor>();
  for (const author of authors) {
    const handle = author.handle.replace(/^@/, "");
    const seen = byHandle.get(handle);
    if (!seen || author.followers > seen.followers) {
      byHandle.set(handle, { handle, followers: author.followers });
    }
  }
  return [...byHandle.values()].sort(
    (a, b) => b.followers - a.followers || a.handle.localeCompare(b.handle),
  );
}

/**
 * Length the way X counts it, close enough for a draft: links count as 23 however long
 * they are, and emoji count double. Everything else is one per character.
 */
export function xLength(text: string): number {
  const withoutLinks = text.replace(
    /https?:\/\/\S+|(?:[\w-]+\.)+(?:fyi|com|net|org|io|uk)\b\S*/g,
    "x".repeat(23),
  );
  let length = 0;
  for (const char of withoutLinks) {
    length += (char.codePointAt(0) ?? 0) > 0xffff ? 2 : 1;
  }
  return length;
}

export interface AnnouncementInput {
  /** Posts in the batch that just went live. */
  count: number;
  /** Archive size after the batch. Omit to leave the total out. */
  total?: number;
  /** Every author in the batch, with follower counts; ranking happens here. */
  authors: BatchAuthor[];
  /** One short line naming a few highlights, e.g. "Swiss grids, hand-drawn type, chrome motion." */
  highlight?: string;
  /** Mention cap, defaults to MAX_MENTIONS. */
  maxMentions?: number;
}

/**
 * Builds the main post and its link reply. If the mentions push the main post over the
 * limit, the smallest accounts drop off the end (and into the "+ N more") until it fits;
 * a highlight line that still leaves it over is dropped before any mention is.
 */
export function buildAnnouncement(input: AnnouncementInput): Announcement {
  const ranked = rankAuthors(input.authors);
  const cap = Math.max(0, input.maxMentions ?? MAX_MENTIONS);
  let shown = ranked.slice(0, cap);
  let highlight = input.highlight?.trim() || null;

  const render = () => {
    const mentions = shown.map((author) => `@${author.handle}`).join(" ");
    const rest = input.count - shown.length;
    const featuring = mentions ? `featuring ${mentions}${rest > 0 ? ` + ${rest} more` : ""}` : null;
    const total =
      input.total === undefined
        ? "link below 👇"
        : `${input.total} posts in the archive now. link below 👇`;
    return [
      `${input.count} new ${input.count === 1 ? "find" : "finds"} just landed on tweetfolio.`,
      highlight,
      featuring,
      total,
    ]
      .filter((line): line is string => line !== null)
      .join("\n\n");
  };

  let main = render();
  while (xLength(main) > X_LIMIT && shown.length > 0) {
    shown = shown.slice(0, -1);
    main = render();
  }
  if (xLength(main) > X_LIMIT && highlight) {
    highlight = null;
    main = render();
  }

  return {
    main,
    reply: [
      "tweetfolio.fyi",
      "hand-picked design posts from X — poster, motion, graphic. new batch up top.",
    ].join("\n\n"),
  };
}
