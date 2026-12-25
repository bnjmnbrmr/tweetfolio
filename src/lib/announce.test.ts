import { describe, expect, it } from "vitest";

import { buildAnnouncement, rankAuthors, xLength, X_LIMIT } from "@/lib/announce";

const author = (handle: string, followers: number) => ({ handle, followers });

describe("rankAuthors", () => {
  it("orders by followers, biggest first", () => {
    expect(
      rankAuthors([author("small", 10), author("big", 1000), author("mid", 100)]).map(
        (a) => a.handle,
      ),
    ).toEqual(["big", "mid", "small"]);
  });

  it("keeps one entry per handle, with the larger count", () => {
    expect(rankAuthors([author("@rushil", 3500), author("rushil", 3553)])).toEqual([
      { handle: "rushil", followers: 3553 },
    ]);
  });

  it("breaks ties by handle so the draft is stable", () => {
    expect(rankAuthors([author("zeta", 5), author("alpha", 5)]).map((a) => a.handle)).toEqual([
      "alpha",
      "zeta",
    ]);
  });
});

describe("xLength", () => {
  it("counts plain text per character", () => {
    expect(xLength("hello")).toBe(5);
  });

  it("counts a link as 23 and an emoji as 2", () => {
    expect(xLength("tweetfolio.fyi")).toBe(23);
    expect(xLength("link below 👇")).toBe(13);
  });
});

describe("buildAnnouncement", () => {
  const batch = [
    author("lloydcreates", 167497),
    author("LogoArchive", 107558),
    author("enigmatriz", 35878),
    author("mikesmith187", 28457),
    author("stevelauda_", 22940),
    author("dakshpixelup", 9124),
    author("formsarchive", 7464),
    author("MelisaSeah", 5301),
  ];

  it("tags only the six biggest authors and folds the rest into + N more", () => {
    const { main, reply } = buildAnnouncement({ count: 21, total: 108, authors: batch });
    expect(main).toContain(
      "featuring @lloydcreates @LogoArchive @enigmatriz @mikesmith187 @stevelauda_ @dakshpixelup + 15 more",
    );
    expect(main).not.toContain("@formsarchive");
    expect(main).toContain("21 new finds just landed on tweetfolio.");
    expect(main).toContain("108 posts in the archive now. link below 👇");
    expect(xLength(main)).toBeLessThanOrEqual(X_LIMIT);
    expect(reply).toContain("tweetfolio.fyi");
  });

  it("keeps the .fyi out of the main post", () => {
    const { main } = buildAnnouncement({ count: 21, total: 108, authors: batch });
    expect(main).not.toContain(".fyi");
  });

  it("drops the smallest mentions until the post fits", () => {
    const long = Array.from({ length: 6 }, (_, i) =>
      author(`averyverylonghandle${i}xyz`, 1000 - i),
    );
    const { main } = buildAnnouncement({
      count: 21,
      total: 108,
      authors: long,
      highlight: "a highlight line that takes its share of the budget too, quite a long one",
    });
    expect(xLength(main)).toBeLessThanOrEqual(X_LIMIT);
  });

  it("handles a single find and a missing total", () => {
    const { main } = buildAnnouncement({ count: 1, authors: [author("solo", 42)] });
    expect(main).toContain("1 new find just landed on tweetfolio.");
    expect(main).toContain("featuring @solo");
    expect(main).not.toContain("more");
    expect(main).toContain("link below 👇");
  });
});
