import { describe, expect, it } from "vitest";

import { buildHero, FAN_TILES, HERO_SLOTS, type HeroPost } from "@/lib/hero";
import type { Sponsor } from "@/lib/sponsors";

function post(n: number, overrides: Partial<HeroPost> = {}): HeroPost {
  return {
    id: String(n),
    url: `https://x.com/studio/status/${n}`,
    authorName: `Studio ${n}`,
    degraded: false,
    featured: false,
    media: { src: `https://img/${n}.jpg`, poster: null },
    ...overrides,
  };
}

const posts = [1, 2, 3, 4, 5, 6].map((n) => post(n));

/** A deterministic stand-in for Math.random. */
function sequence(values: number[]) {
  let i = 0;
  return () => values[i++ % values.length] ?? 0;
}

// A name the card manifest does not know, so the tests stay about buildHero and not about
// whatever the last `bun run sponsors:cards` found in the world.
const sponsor: Sponsor = {
  name: "Acme",
  tagline: "Screens for your screens",
  url: "https://acme.test/",
  icon: "/sponsors/acme.png",
};

const keys = (fan: (unknown | undefined)[]) =>
  fan.map((item) => (item as { key: string } | undefined)?.key);
const filled = (fan: (unknown | undefined)[]) => fan.filter(Boolean).length;

describe("buildHero", () => {
  it("fills every tile with a post that has a picture", () => {
    const fan = buildHero({ posts, sponsors: [] });
    expect(fan).toHaveLength(HERO_SLOTS);
    expect(filled(fan)).toBe(HERO_SLOTS);
    expect(new Set(keys(fan)).size).toBe(HERO_SLOTS);
  });

  it("skips text-only and degraded posts", () => {
    const mixed = [post(1), post(2, { media: null }), post(3, { degraded: true })];
    const fan = buildHero({ posts: mixed, sponsors: [] });
    expect(filled(fan)).toBe(1);
    expect(keys(fan)[2]).toBe("post-1");
  });

  it("always keeps the curator's featured posts in the fan", () => {
    const archive = [
      post(1, { featured: true }),
      post(2),
      post(3),
      post(4),
      post(5),
      post(6),
      post(7),
    ];
    for (const roll of [0.05, 0.5, 0.95]) {
      const fan = buildHero({ posts: archive, sponsors: [], random: () => roll });
      expect(keys(fan)).toContain("post-1");
      expect(filled(fan)).toBe(HERO_SLOTS);
    }
  });

  it("shows a tile for every slot", () => {
    expect(FAN_TILES).toHaveLength(HERO_SLOTS);
    expect(FAN_TILES[2]).toMatchObject({ w: 260, z: 5 });
  });

  it("draws every tile in a 16:9 card", () => {
    for (const tile of FAN_TILES) {
      expect(tile.w / tile.h).toBeCloseTo(16 / 9, 1);
    }
  });

  it("fills a short archive from the middle outward", () => {
    const fan = buildHero({ posts: posts.slice(0, 3), sponsors: [] });
    expect(filled(fan)).toBe(3);
    expect(fan[0]).toBeUndefined();
    expect(fan[4]).toBeUndefined();
    expect(fan[2]).toBeDefined();
  });

  it("shows a different fan for a different roll of the dice", () => {
    const first = buildHero({ posts, sponsors: [], random: sequence([0.1, 0.9, 0.35, 0.7, 0.2]) });
    const second = buildHero({
      posts,
      sponsors: [],
      random: sequence([0.8, 0.05, 0.6, 0.15, 0.95]),
    });
    expect(keys(first)).not.toEqual(keys(second));
  });

  it("draws the same fan twice from the same roll", () => {
    const a = buildHero({ posts, sponsors: [], random: sequence([0.3, 0.6, 0.1, 0.9, 0.45]) });
    const b = buildHero({ posts, sponsors: [], random: sequence([0.3, 0.6, 0.1, 0.9, 0.45]) });
    expect(a).toEqual(b);
  });

  it("pins a sponsor into the middle tile", () => {
    const fan = buildHero({ posts, sponsors: [{ ...sponsor, hero: true }] });
    expect(fan[2]).toMatchObject({
      kind: "sponsor",
      label: sponsor.name,
      // No snapshot in the manifest: the tile shows the sponsor's mark, uncropped.
      image: sponsor.icon,
      mark: true,
    });
    // The pinned tile is a measured slot too, so its link carries the hero tag.
    expect(fan[2]?.href).toContain("utm_content=hero");
    expect(filled(fan)).toBe(HERO_SLOTS);
    expect(fan[2]?.kind).toBe("sponsor");
  });

  it("steps further pins outward from the middle", () => {
    const sponsors = ["A", "B"].map((name) => ({ ...sponsor, name, hero: true }));
    const fan = buildHero({ posts, sponsors, random: () => 0 });
    expect([keys(fan)[2], keys(fan)[1]]).toEqual(["sponsor-B", "sponsor-A"]);
    expect(filled(fan)).toBe(HERO_SLOTS);
  });

  it("gives the top slot to another sponsor on the next visit", () => {
    const sponsors = ["A", "B"].map((name) => ({ ...sponsor, name, hero: true }));
    const first = buildHero({ posts, sponsors, random: sequence([0.1, 0.9, 0.4]) });
    const second = buildHero({ posts, sponsors, random: sequence([0.9, 0.1, 0.6]) });
    expect(keys(first)[2]).not.toBe(keys(second)[2]);
    // Both stay in the fan; only the order they are placed in changes.
    const pinned = (fan: (unknown | undefined)[]) =>
      new Set(keys(fan).filter((key) => key?.startsWith("sponsor-")));
    expect(pinned(first)).toEqual(pinned(second));
  });

  it("gives a post a picture, never a mark", () => {
    const fan = buildHero({ posts, sponsors: [] });
    expect(fan.every((item) => item?.mark === false)).toBe(true);
  });

  it("leaves sponsors out unless they are marked hero", () => {
    const fan = buildHero({ posts, sponsors: [sponsor] });
    expect(fan.every((item) => item === undefined || item.kind === "post")).toBe(true);
  });

  it("does not overflow when pinned sponsors fill the fan", () => {
    const sponsors = Array.from({ length: 7 }, (_, i) => ({
      ...sponsor,
      name: `S${i}`,
      hero: true,
    }));
    const fan = buildHero({ posts, sponsors });
    expect(fan).toHaveLength(HERO_SLOTS);
    expect(fan.every((item) => item?.kind === "sponsor")).toBe(true);
    // Five different sponsors, drawn from the seven that were pinned.
    expect(new Set(keys(fan)).size).toBe(HERO_SLOTS);
  });

  it("uses a video's poster frame when it has one", () => {
    const fan = buildHero({
      posts: [post(1, { media: { src: "https://video/1.mp4", poster: "https://img/poster.jpg" } })],
      sponsors: [],
    });
    expect(fan[2]?.image).toBe("https://img/poster.jpg");
  });

  it("offers a picture's small copy to the hero tile, but never for a clip's poster or an older row", () => {
    const small = buildHero({
      posts: [
        post(1, {
          media: { src: "https://img/1.webp", poster: null, small: "https://img/1-small.webp" },
        }),
      ],
      sponsors: [],
    });
    expect(small[2]?.srcSet).toBe("https://img/1-small.webp 1200w, https://img/1.webp 1600w");

    const old = buildHero({ posts: [post(1)], sponsors: [] });
    expect(old[2]?.srcSet).toBeUndefined();

    const clip = buildHero({
      posts: [
        post(1, {
          media: {
            src: "https://video/1.mp4",
            poster: "https://img/poster.jpg",
            small: "https://img/nope.webp",
          },
        }),
      ],
      sponsors: [],
    });
    expect(clip[2]?.srcSet).toBeUndefined();
  });

  it("leaves every tile empty when the archive is empty", () => {
    const fan = buildHero({ posts: [], sponsors: [] });
    expect(fan).toHaveLength(HERO_SLOTS);
    expect(filled(fan)).toBe(0);
  });
});
