import { describe, expect, it } from "vitest";

import { parsePreview, previewFromTweet, serializePreview } from "@/lib/preview-record";

const tweet = (media: Record<string, unknown> | null) => ({
  text: "A post",
  created_timestamp: 1_714_729_200,
  author: { name: "Studio", screen_name: "studio", avatar_url: "https://pbs.twimg.com/avatar.jpg" },
  media,
});

const photo = (url: string, width = 1200, height = 800) => ({ url, width, height });

describe("previewFromTweet", () => {
  it("keeps a single photo with the size the post reports", () => {
    const preview = previewFromTweet(tweet({ photos: [photo("https://pbs.twimg.com/a.jpg")] }));
    expect(preview?.items).toHaveLength(1);
    expect(preview?.items[0]).toEqual({
      type: "photo",
      src: "https://pbs.twimg.com/a.jpg",
      poster: null,
      width: 1200,
      height: 800,
    });
    expect(preview?.authorHandle).toBe("studio");
    expect(preview?.date).toBe(new Date(1_714_729_200 * 1000).toISOString());
  });

  it("keeps every photo of a carousel, in the post's order", () => {
    const preview = previewFromTweet(
      tweet({ photos: [photo("a.jpg"), photo("b.jpg"), photo("c.jpg")] }),
    );
    expect(preview?.items.map((item) => item.src)).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
  });

  it("stops at four, the most X allows", () => {
    const preview = previewFromTweet(
      tweet({
        photos: [photo("a.jpg"), photo("b.jpg"), photo("c.jpg"), photo("d.jpg"), photo("e.jpg")],
      }),
    );
    expect(preview?.items).toHaveLength(4);
  });

  it("keeps a clip's poster and falls back to 16:9 when the size is missing", () => {
    const preview = previewFromTweet(
      tweet({
        videos: [
          { url: "https://video.twimg.com/a.mp4", thumbnail_url: "https://pbs.twimg.com/p.jpg" },
        ],
      }),
    );
    expect(preview?.items).toEqual([
      {
        type: "video",
        src: "https://video.twimg.com/a.mp4",
        poster: "https://pbs.twimg.com/p.jpg",
        width: 16,
        height: 9,
      },
    ]);
  });

  it("says nothing about a post with no picture or clip", () => {
    expect(previewFromTweet(tweet(null))).toBeNull();
    expect(previewFromTweet(tweet({ photos: [{ width: 4, height: 3 }] }))).toBeNull();
  });
});

describe("parsePreview", () => {
  const card = {
    items: [
      {
        type: "photo" as const,
        src: "https://cdn.jsdelivr.net/1.jpg",
        poster: null,
        width: 1200,
        height: 800,
      },
      {
        type: "photo" as const,
        src: "https://cdn.jsdelivr.net/2.jpg",
        poster: null,
        width: 1200,
        height: 800,
      },
    ],
    authorName: "Studio",
    authorHandle: "studio",
    avatar: null,
    date: "2024-05-03T09:00:00.000Z",
  };

  it("reads back what serializePreview wrote", () => {
    const preview = parsePreview(serializePreview(card));
    expect(preview?.items).toHaveLength(2);
    expect(preview?.items[1]?.src).toBe("https://cdn.jsdelivr.net/2.jpg");
    expect(preview?.authorName).toBe("Studio");
  });

  it("reads an old row's single media object as a card of one", () => {
    const legacy = JSON.stringify({
      media: {
        type: "photo",
        src: "https://cdn.jsdelivr.net/old.jpg",
        poster: null,
        width: 4,
        height: 3,
      },
      authorName: "Studio",
      authorHandle: "studio",
      avatar: null,
      date: null,
    });
    const preview = parsePreview(legacy);
    expect(preview?.items).toHaveLength(1);
    expect(preview?.items[0]?.src).toBe("https://cdn.jsdelivr.net/old.jpg");
  });

  it("is a row without a card, not a crash, when the column holds something else", () => {
    expect(parsePreview("not json")).toBeNull();
    expect(parsePreview("")).toBeNull();
    expect(parsePreview('{"items":[]}')).toBeNull();
    expect(parsePreview('{"items":[{"type":"gif","src":"x"}]}')).toBeNull();
  });

  it("drops an item without a source but keeps the rest", () => {
    const preview = parsePreview(
      '{"items":[{"type":"photo","src":""},{"type":"photo","src":"https://cdn.jsdelivr.net/2.jpg"}]}',
    );
    expect(preview?.items).toHaveLength(1);
  });

  it("fills a missing size with the ratio of its type", () => {
    const preview = parsePreview(
      '{"items":[{"type":"video","src":"https://cdn.jsdelivr.net/a.mp4"}]}',
    );
    expect(preview?.items[0]?.width).toBe(16);
    expect(preview?.items[0]?.height).toBe(9);
  });

  it("keeps a picture's small copy, and drops one attached to anything else", () => {
    const preview = parsePreview(
      JSON.stringify({
        items: [
          {
            type: "photo",
            src: "https://cdn.jsdelivr.net/1-photo.webp",
            small: "https://cdn.jsdelivr.net/1-small.webp",
            poster: null,
            width: 4,
            height: 3,
          },
          {
            type: "video",
            src: "https://cdn.jsdelivr.net/video.mp4",
            small: "https://cdn.jsdelivr.net/nope.webp",
            poster: null,
            width: 16,
            height: 9,
          },
        ],
      }),
    );
    expect(preview?.items[0]?.small).toBe("https://cdn.jsdelivr.net/1-small.webp");
    expect(preview?.items[1]?.small).toBeUndefined();
  });

  it("writes `small` only when a picture has one, so older rows read and write the same", () => {
    const withSmall = serializePreview({
      ...card,
      items: [{ ...card.items[0]!, small: "https://cdn.jsdelivr.net/1-small.webp" }],
    });
    expect(withSmall).toContain('"small":"https://cdn.jsdelivr.net/1-small.webp"');
    expect(serializePreview(card)).not.toContain("small");
  });
});
