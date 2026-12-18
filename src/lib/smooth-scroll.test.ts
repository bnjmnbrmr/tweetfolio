import { afterEach, describe, expect, it, vi } from "vitest";

import { easeInOut, scrollDuration, smoothScrollTo } from "./smooth-scroll";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("easeInOut", () => {
  it("starts and ends at rest and passes straight through the middle", () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(0.5)).toBe(0.5);
    expect(easeInOut(1)).toBe(1);
  });

  it("moves faster in the middle than at either end", () => {
    expect(easeInOut(0.25)).toBeLessThan(0.25);
    expect(easeInOut(0.75)).toBeGreaterThan(0.75);
  });
});

describe("scrollDuration", () => {
  it("keeps short hops brisk and caps long jumps just over a second", () => {
    expect(scrollDuration(0)).toBe(380);
    expect(scrollDuration(1000)).toBeGreaterThan(380);
    expect(scrollDuration(1000)).toBeLessThan(1100);
    expect(scrollDuration(100000)).toBe(1100);
  });

  it("takes longer for a longer trip", () => {
    expect(scrollDuration(2000)).toBeGreaterThan(scrollDuration(500));
  });
});

describe("smoothScrollTo", () => {
  it("jumps straight to the card when the reader asked for less motion", () => {
    const target = document.createElement("div");
    const scrollIntoView = vi.fn();
    target.scrollIntoView = scrollIntoView;
    const onDone = vi.fn();

    const stop = smoothScrollTo(target, { reduce: true, onDone });
    stop();

    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  describe("animated glide", () => {
    function stage({ docTop, height }: { docTop: number; height: number }) {
      let scrollY = 0;
      let now = 0;
      let pending: FrameRequestCallback | null = null;
      const scrollTo = vi.fn((_x: number, y: number) => {
        scrollY = y;
      });
      Object.defineProperty(window, "scrollTo", {
        configurable: true,
        writable: true,
        value: scrollTo,
      });
      Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
      Object.defineProperty(document.documentElement, "scrollHeight", {
        configurable: true,
        value: 10000,
      });
      const cancelAnimationFrame = vi.fn();
      vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
        pending = cb;
        return 1;
      });
      vi.stubGlobal("cancelAnimationFrame", cancelAnimationFrame);
      vi.spyOn(performance, "now").mockImplementation(() => now);

      const target = document.createElement("div");
      target.getBoundingClientRect = () =>
        ({
          top: docTop - scrollY,
          height,
          bottom: docTop - scrollY + height,
          left: 0,
          right: 0,
          width: 0,
          x: 0,
          y: docTop - scrollY,
          toJSON: () => ({}),
        }) as DOMRect;

      return {
        target,
        scrollTo,
        cancelAnimationFrame,
        getY: () => scrollY,
        pending: () => pending !== null,
        runFrame: (time: number) => {
          now = time;
          const cb = pending;
          pending = null;
          cb?.(time);
        },
      };
    }

    it("eases down the page and lands the card in the middle of the screen", () => {
      /* A 200px card at 5000px down an 800px window rests at 4700: 680px of it above centre. */
      const s = stage({ docTop: 5000, height: 200 });
      const onDone = vi.fn();
      smoothScrollTo(s.target, { reduce: false, onDone });

      const duration = scrollDuration(4700);
      s.runFrame(0);
      s.runFrame(100);
      const early = s.getY();
      s.runFrame(duration / 2);
      const middle = s.getY();
      s.runFrame(duration * 0.9);
      const late = s.getY();
      s.runFrame(duration);

      expect(early).toBeGreaterThan(0);
      expect(middle).toBeGreaterThan(early);
      expect(late).toBeGreaterThan(middle);
      expect(late).toBeLessThan(4700);
      expect(Math.abs(middle - 2350)).toBeLessThan(20);
      expect(s.getY()).toBe(4700);
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(s.pending()).toBe(false);

      // The card is lit and the page stays put once the glide is over.
      window.dispatchEvent(new Event("wheel"));
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(s.scrollTo).toHaveBeenLastCalledWith(0, 4700);
    });

    it("stops at once when the reader scrolls by hand", () => {
      const s = stage({ docTop: 5000, height: 200 });
      const onDone = vi.fn();
      smoothScrollTo(s.target, { reduce: false, onDone });

      s.runFrame(0);
      s.runFrame(120);
      const before = s.getY();
      expect(before).toBeGreaterThan(0);

      window.dispatchEvent(new Event("wheel"));

      expect(onDone).toHaveBeenCalledTimes(1);
      expect(s.cancelAnimationFrame).toHaveBeenCalled();
      const calls = s.scrollTo.mock.calls.length;
      s.runFrame(240);
      expect(s.scrollTo.mock.calls.length).toBe(calls);
      expect(s.getY()).toBe(before);
    });

    it("shuts up without landing when the roll is cancelled", () => {
      const s = stage({ docTop: 5000, height: 200 });
      const onDone = vi.fn();
      const stop = smoothScrollTo(s.target, { reduce: false, onDone });
      stop();

      window.dispatchEvent(new Event("wheel"));
      s.runFrame(100);

      expect(onDone).not.toHaveBeenCalled();
      expect(s.scrollTo).not.toHaveBeenCalled();
    });
  });
});
