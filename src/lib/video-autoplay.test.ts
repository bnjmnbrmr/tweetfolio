import { describe, expect, it } from "vitest";

import { canAutoplayInline, connectionSavesData } from "./video-autoplay";

const base = {
  userAgent: "",
  platform: "Linux x86_64",
  maxTouchPoints: 0,
  inlinePlayable: false,
};

describe("canAutoplayInline", () => {
  it("lets desktop and Android browsers play their clips", () => {
    expect(canAutoplayInline(base)).toBe(true);
    expect(
      canAutoplayInline({
        ...base,
        userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile Safari/537.36",
        platform: "Linux armv8l",
        maxTouchPoints: 5,
      }),
    ).toBe(true);
  });

  it("refuses when an iPhone web view forbids inline playback", () => {
    expect(
      canAutoplayInline({
        ...base,
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148",
        platform: "iPhone",
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });

  it("allows an iPhone that plays video inline", () => {
    expect(
      canAutoplayInline({
        ...base,
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148",
        platform: "iPhone",
        maxTouchPoints: 5,
        inlinePlayable: true,
      }),
    ).toBe(true);
  });

  it("treats an iPhone platform as iOS even when the app changes its user agent", () => {
    expect(
      canAutoplayInline({
        ...base,
        userAgent: "CustomWebView/1.0",
        platform: "iPhone",
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });

  it("treats a touch Mac as an iPad", () => {
    expect(canAutoplayInline({ ...base, platform: "MacIntel", maxTouchPoints: 5 })).toBe(false);
  });
});

describe("connectionSavesData", () => {
  it("says no when the browser gives no hint, or a fast connection", () => {
    expect(connectionSavesData(null)).toBe(false);
    expect(connectionSavesData(undefined)).toBe(false);
    expect(connectionSavesData({})).toBe(false);
    expect(connectionSavesData({ effectiveType: "4g" })).toBe(false);
  });

  it("says yes when the reader asked to save data, whatever the speed", () => {
    expect(connectionSavesData({ saveData: true, effectiveType: "4g" })).toBe(true);
  });

  it("says yes on a slow connection", () => {
    for (const effectiveType of ["slow-2g", "2g", "3g", "3G"]) {
      expect(connectionSavesData({ effectiveType, saveData: false })).toBe(true);
    }
  });
});
