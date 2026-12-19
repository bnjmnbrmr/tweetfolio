/**
 * The fan at the top of the page: its tiles, and what fills them.
 *
 * Pictures are archive posts drawn at random, so every visit looks different. Posts
 * the curator marked featured in Notion always get a tile (their positions are still
 * shuffled), and a sponsor marked `hero` in src/lib/sponsors.ts takes the middle tile,
 * with the remaining tiles filled by the draw.
 *
 * FAN_TILES lives here so the fan's shape and the pin share one owner; the returned
 * array is indexed by tile, left to right, and may contain holes: an archive with
 * three pictures fills the middle and its two neighbours and leaves the outer tiles
 * empty, which the fan renders as placeholders.
 */
import { photoSrcSet } from "./responsive";
import { sponsorCard, sponsorHref, type Sponsor } from "./sponsors";

/**
 * The fan's tiles, left to right: offset, tilt, size and stacking.
 *
 * Every tile is 16:9, because every tile holds a screen: an archive post's media, or the
 * sponsor's own hero section. The middle card is the largest and sits on top; its
 * neighbours step out, down and back.
 */
export const FAN_TILES = [
  { x: -232, y: 26, r: -8, w: 148, h: 83, z: 1 },
  { x: -132, y: 11, r: -4, w: 186, h: 105, z: 2 },
  { x: 0, y: 0, r: 0, w: 260, h: 146, z: 5 },
  { x: 132, y: 11, r: 4, w: 186, h: 105, z: 2 },
  { x: 232, y: 26, r: 8, w: 148, h: 83, z: 1 },
] as const;

export const HERO_SLOTS = FAN_TILES.length;

/** The tile the fan is built around: the biggest, on top, and the only one in focus. */
export const CENTER_TILE = 2;

/**
 * The order tiles are claimed in: middle first, then outward, left before right.
 * A pinned sponsor takes the middle, a second pin the near-left tile, and so on, and
 * a short archive fills its pictures symmetrically for the same reason.
 */
const TILE_ORDER = [2, 1, 3, 0, 4];

/** Only what the fan reads, so a Tweet or anything tweet-shaped can be passed in. */
export type HeroPost = {
  id: string;
  url: string;
  authorName: string;
  degraded: boolean;
  featured?: boolean;
  media: { src: string; poster: string | null; small?: string | null } | null;
};

export type HeroItem = {
  key: string;
  kind: "post" | "sponsor";
  href: string;
  image: string;
  /** The image's responsive candidates, when it has a small copy beside the main file. */
  srcSet?: string;
  label: string;
  /** True when the picture is a mark, not a screen: it sits on the card's ground, uncropped. */
  mark: boolean;
};

export function buildHero(input: {
  posts: HeroPost[];
  sponsors: Sponsor[];
  random?: () => number;
}): (HeroItem | undefined)[] {
  const random = input.random ?? Math.random;
  const fan: (HeroItem | undefined)[] = new Array(HERO_SLOTS).fill(undefined);

  const shuffle = <T>(items: T[]): T[] => {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      const here = copy[i];
      const there = copy[j];
      if (here === undefined || there === undefined) continue;
      copy[i] = there;
      copy[j] = here;
    }
    return copy;
  };

  // The middle tile is the top slot, and it is not sold for good: the pinned sponsors are
  // drawn in a different order on every visit, so with more than one they take turns in it.
  shuffle(input.sponsors.filter((s) => s.hero))
    .slice(0, HERO_SLOTS)
    .forEach((s, i) => {
      const tile = TILE_ORDER[i];
      if (tile === undefined) return;
      const card = sponsorCard(s);
      fan[tile] = {
        key: `sponsor-${s.name}`,
        kind: "sponsor",
        href: sponsorHref(s, "hero"),
        // A file of our own: the browser never asks the sponsor's site for a pixel.
        image: card?.src ?? s.icon,
        label: s.name,
        mark: card === null,
      };
    });

  // Degraded posts have no picture to show, so they never take a tile. Featured posts
  // come first so the curator's picks always appear; their order is still a draw.
  const visual = input.posts.filter(
    (p): p is HeroPost & { media: NonNullable<HeroPost["media"]> } =>
      p.media !== null && !p.degraded,
  );
  const pool = [
    ...shuffle(visual.filter((p) => p.featured)),
    ...shuffle(visual.filter((p) => !p.featured)),
  ];

  // A short archive fills the middle outward so the fan looks intentional; a full one
  // scatters, so even the curator's picks change tile from visit to visit.
  const free = TILE_ORDER.filter((tile) => fan[tile] === undefined);
  const targets = pool.length >= free.length ? shuffle(free) : free;
  pool.slice(0, targets.length).forEach((p, i) => {
    const tile = targets[i];
    if (tile === undefined) return;
    const srcSet = p.media.poster ? undefined : photoSrcSet(p.media);
    fan[tile] = {
      key: `post-${p.id}`,
      kind: "post",
      href: p.url,
      image: p.media.poster ?? p.media.src,
      label: p.authorName,
      mark: false,
      ...(srcSet ? { srcSet } : {}),
    };
  });

  return fan;
}
