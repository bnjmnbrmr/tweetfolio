import { describe, expect, it } from "vitest";

import { previewContent } from "@/lib/publish.server";
import { isVisualPost, rowFromPage } from "@/lib/tweets.server";

/* The writer and the reader have to agree on the row, or a published post is a 200 with no card
 * on the wall. This is the shape /admin writes, read back. */
describe("a row as /admin writes it", () => {
  it("reads back with its link, card, words, tags and date", () => {
    const record = previewContent({
      items: [
        {
          type: "photo",
          src: "https://cdn.jsdelivr.net/x.webp",
          poster: null,
          width: 4,
          height: 3,
        },
      ],
      authorName: "Studio",
      authorHandle: "studio",
      avatar: null,
      date: null,
    });
    const row = rowFromPage({
      properties: {
        Name: { type: "title", title: [{ plain_text: "@studio" }] },
        Content: { type: "rich_text", rich_text: [{ plain_text: "A quiet onboarding flow" }] },
        Link: { type: "url", url: "https://x.com/studio/status/123" },
        Preview: { type: "rich_text", rich_text: [{ plain_text: record }] },
        "Added date": { type: "date", date: { start: "2026-12-06" } },
        Tags: { type: "multi_select", multi_select: [{ name: "Minimal" }] },
        Category: { type: "select", select: null },
      },
    });
    expect(row?.id).toBe("123");
    expect(row?.text).toBe("A quiet onboarding flow");
    expect(row?.tags).toEqual(["Minimal"]);
    expect(row?.date).toBe("2026-12-06");
    expect(row?.preview?.items[0]?.src).toBe("https://cdn.jsdelivr.net/x.webp");
    expect(isVisualPost({ media: row?.preview?.items[0] ?? null, degraded: false })).toBe(true);
  });
});

describe("isVisualPost", () => {
  const photo = { type: "photo", src: "a.jpg", poster: null, width: 4, height: 3 };

  it("keeps a post with a photo", () => {
    expect(isVisualPost({ media: photo, degraded: false })).toBe(true);
  });

  it("keeps a post with a video", () => {
    expect(isVisualPost({ media: { ...photo, type: "video" }, degraded: false })).toBe(true);
  });

  it("drops a resolved post that is text only", () => {
    expect(isVisualPost({ media: null, degraded: false })).toBe(false);
  });

  it("keeps a degraded post, since a failed preview is not proof of text-only", () => {
    expect(isVisualPost({ media: null, degraded: true })).toBe(true);
  });
});

describe("rowFromPage", () => {
  const rich = (plain: string) => ({ type: "rich_text", rich_text: [{ plain_text: plain }] });
  const page = (properties: Record<string, unknown>) =>
    ({ properties }) as { properties: Record<string, Record<string, unknown>> };
  const link = { type: "url", url: "https://x.com/studio/status/123" };

  it("takes the post's words from a property named for them", () => {
    const row = rowFromPage(
      page({
        Link: link,
        Notes: rich("A far longer note that is not the post at all, just bookkeeping."),
        Content: rich("The post itself."),
      }),
    );
    expect(row?.text).toBe("The post itself.");
  });

  it("never takes a title that is only an @handle as the post's words", () => {
    const row = rowFromPage(
      page({
        Link: link,
        Name: { type: "title", title: [{ plain_text: "@studio" }] },
      }),
    );
    expect(row?.text).toBe("");
  });

  it("still takes the content column when the title is only an @handle", () => {
    const row = rowFromPage(
      page({
        Link: link,
        Name: { type: "title", title: [{ plain_text: "@studio" }] },
        Content: rich("The post itself."),
      }),
    );
    expect(row?.text).toBe("The post itself.");
  });

  it("keeps a title that holds real words as the fallback caption", () => {
    const row = rowFromPage(
      page({
        Link: link,
        Name: { type: "title", title: [{ plain_text: "A quiet onboarding flow" }] },
      }),
    );
    expect(row?.text).toBe("A quiet onboarding flow");
  });

  it("falls back to the longest text that is not the link", () => {
    const row = rowFromPage(
      page({ Link: link, Notes: rich("short"), Description: rich("the longest text here") }),
    );
    expect(row?.text).toBe("the longest text here");
  });

  it("never reads the link column as the post's words", () => {
    const row = rowFromPage(page({ Link: link, Post: rich("https://x.com/studio/status/123") }));
    expect(row?.text).toBe("");
  });

  it("still needs a post link", () => {
    expect(rowFromPage(page({ Content: rich("no link here") }))).toBeNull();
  });

  const box = (checked: boolean) => ({ type: "checkbox", checkbox: checked });

  it("ignores a checkbox that is not the curator's mark", () => {
    expect(rowFromPage(page({ Link: link, Published: box(true) }))?.featured).toBe(false);
  });

  it("reads the no-text tick so the text scan can skip a post without words", () => {
    expect(rowFromPage(page({ Link: link, "No text on X": box(true) }))?.noText).toBe(true);
    expect(rowFromPage(page({ Link: link, "No text": box(true) }))?.noText).toBe(true);
    expect(rowFromPage(page({ Link: link, Published: box(true) }))?.noText).toBe(false);
    expect(rowFromPage(page({ Link: link, Content: rich("Words") }))?.noText).toBe(false);
  });

  it("reads the curator's date, whatever the property is called", () => {
    const dated = { type: "date", date: { start: "2024-05-01" } };
    expect(rowFromPage(page({ Link: link, Added: dated }))?.date).toBe("2024-05-01");
  });

  it("leaves the date empty when the row has none, so the post's own date stands", () => {
    expect(rowFromPage(page({ Link: link, Date: { type: "date", date: null } }))?.date).toBeNull();
  });
});
