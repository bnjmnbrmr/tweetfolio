import { describe, expect, it } from "vitest";

import { IMAGE_MAX_WIDTH, IMAGE_SMALL_WIDTH, photoSrcSet } from "@/lib/responsive";

describe("photoSrcSet", () => {
  it("offers the small copy and the main file, with their widths", () => {
    expect(
      photoSrcSet({
        src: "https://cdn.jsdelivr.net/1-photo-abcd.webp",
        small: "https://cdn.jsdelivr.net/1-small-ef01.webp",
      }),
    ).toBe(
      `https://cdn.jsdelivr.net/1-small-ef01.webp ${IMAGE_SMALL_WIDTH}w, https://cdn.jsdelivr.net/1-photo-abcd.webp ${IMAGE_MAX_WIDTH}w`,
    );
  });

  it("has nothing to choose from without a small copy, so the attribute stays off", () => {
    expect(photoSrcSet({ src: "https://cdn.jsdelivr.net/1-photo-abcd.jpg" })).toBeUndefined();
    expect(
      photoSrcSet({ src: "https://cdn.jsdelivr.net/1-photo-abcd.jpg", small: null }),
    ).toBeUndefined();
    expect(
      photoSrcSet({ src: "https://cdn.jsdelivr.net/1-photo-abcd.jpg", small: "" }),
    ).toBeUndefined();
  });
});
