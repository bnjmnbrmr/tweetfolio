import { describe, expect, it } from "vitest";

import {
  authorSlug,
  mediaCdnUrl,
  mediaFingerprint,
  mediaFile,
  mediaFolder,
  mediaPathFromUrl,
} from "@/lib/media-path";

describe("authorSlug", () => {
  it("lower-cases the handle, since the path is also a URL", () => {
    expect(authorSlug("Studio")).toBe("studio");
    expect(authorSlug("  Bremlo_ ")).toBe("bremlo_");
  });

  it("drops anything that would make a bad directory name", () => {
    expect(authorSlug("a/b c.d")).toBe("abcd");
  });

  it("has somewhere to put a post whose author is unknown", () => {
    expect(authorSlug("")).toBe("unknown");
    expect(authorSlug("///")).toBe("unknown");
  });
});

describe("mediaFolder", () => {
  it("puts each post in its own folder under its author", () => {
    expect(mediaFolder("Studio", "1893456789012345678")).toBe("media/studio/1893456789012345678");
  });

  it("keeps two posts by the same author apart", () => {
    const first = mediaFolder("studio", "111");
    const second = mediaFolder("studio", "222");
    expect(first).not.toBe(second);
    expect(first.startsWith("media/studio/")).toBe(true);
  });
});

describe("mediaFile", () => {
  it("numbers the pictures of a carousel in the post's order", () => {
    const folder = mediaFolder("studio", "111");
    expect(mediaFile(folder, "photo", "9f2c1a4b", "jpg", 1)).toBe(
      "media/studio/111/1-photo-9f2c1a4b.jpg",
    );
    expect(mediaFile(folder, "photo", "0ab12c3d", "jpg", 2)).toBe(
      "media/studio/111/2-photo-0ab12c3d.jpg",
    );
  });

  it("puts a picture's small copy beside it under the same number", () => {
    const folder = mediaFolder("studio", "111");
    expect(mediaFile(folder, "small", "31ac9d02", "webp", 1)).toBe(
      "media/studio/111/1-small-31ac9d02.webp",
    );
    expect(mediaFile(folder, "small", "31ac9d02", "webp")).toBe(
      "media/studio/111/small-31ac9d02.webp",
    );
  });

  it("leaves a lone clip and its poster unnumbered, side by side", () => {
    const folder = mediaFolder("studio", "111");
    expect(mediaFile(folder, "video", "aaaa1111", "mp4")).toBe(
      "media/studio/111/video-aaaa1111.mp4",
    );
    expect(mediaFile(folder, "poster", "aaaa1111", "jpg")).toBe(
      "media/studio/111/poster-aaaa1111.jpg",
    );
  });
});

describe("mediaPathFromUrl", () => {
  it("reads the repository path out of our own CDN address", () => {
    expect(mediaPathFromUrl(mediaCdnUrl("media/studio/111/1-photo-9f2c1a4b.webp"))).toBe(
      "media/studio/111/1-photo-9f2c1a4b.webp",
    );
    expect(mediaPathFromUrl(`${mediaCdnUrl("media/studio/111/a.webp")}?v=2`)).toBe(
      "media/studio/111/a.webp",
    );
  });

  it("refuses other hosts, other folders, and paths that try to walk out", () => {
    expect(mediaPathFromUrl("https://pbs.twimg.com/media/a.jpg")).toBeNull();
    expect(
      mediaPathFromUrl("https://cdn.jsdelivr.net/gh/other/repo@main/media/studio/111/a.webp"),
    ).toBeNull();
    expect(mediaPathFromUrl(mediaCdnUrl("public/a.webp"))).toBeNull();
    expect(mediaPathFromUrl(mediaCdnUrl("media/studio/../../etc/passwd"))).toBeNull();
    expect(mediaPathFromUrl(mediaCdnUrl("media/studio/111"))).toBeNull();
  });
});

describe("mediaFingerprint", () => {
  it("names the same bytes with the same eight hex characters, and ignores bytes past 64 KiB", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const first = await mediaFingerprint(bytes);
    expect(first).toMatch(/^[0-9a-f]{8}$/);
    expect(await mediaFingerprint(bytes)).toBe(first);
    expect(await mediaFingerprint(new Uint8Array([1, 2, 3, 5]))).not.toBe(first);

    const long = new Uint8Array(70_000);
    long.set([7, 7, 7, 7], 0);
    const tail = new Uint8Array(70_000);
    tail.set([7, 7, 7, 7], 0);
    tail[69_999] = 9;
    expect(await mediaFingerprint(long)).toBe(await mediaFingerprint(tail));
  });
});
