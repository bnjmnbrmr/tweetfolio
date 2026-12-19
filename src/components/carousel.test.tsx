import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Carousel } from "@/components/carousel";
import { activeIndex, CAROUSEL_MS } from "@/lib/carousel";
import type { PreviewMedia } from "@/lib/preview-record";
import { CARD_IMAGE_SIZES } from "@/lib/responsive";

const photo = (name: string): PreviewMedia => ({
  type: "photo",
  src: `https://cdn.example/${name}.jpg`,
  poster: null,
  width: 4,
  height: 3,
});

const four = [photo("a"), photo("b"), photo("c"), photo("d")];

/**
 * jsdom has no IntersectionObserver. This stands in for it and lets a test say whether the frame is
 * on screen, which is the only thing the carousel asks it.
 */
class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  private callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    FakeIntersectionObserver.instances.push(this);
  }

  observe() {}
  unobserve() {}
  disconnect() {}

  report(isIntersecting: boolean) {
    this.callback(
      [{ isIntersecting } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    );
  }
}

const latest = () => {
  const observer = FakeIntersectionObserver.instances.at(-1);
  if (!observer) throw new Error("the carousel never observed its frame");
  return observer;
};

/** The picture currently on show, by its source. */
const showing = (container: HTMLElement) =>
  container.querySelector("img[data-active]")?.getAttribute("src") ?? null;

beforeEach(() => {
  vi.useFakeTimers();
  FakeIntersectionObserver.instances = [];
  Object.defineProperty(globalThis, "IntersectionObserver", {
    writable: true,
    configurable: true,
    value: FakeIntersectionObserver,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(globalThis, "IntersectionObserver");
});

describe("activeIndex", () => {
  it("never points past the pictures in hand", () => {
    expect(activeIndex(3, 2)).toBe(1);
    expect(activeIndex(2, 4)).toBe(2);
    expect(activeIndex(-1, 4)).toBe(0);
    expect(activeIndex(0, 0)).toBe(0);
  });
});

describe("Carousel", () => {
  it("clamps and resets when the card is handed a post with fewer pictures", () => {
    const { container, rerender } = render(<Carousel items={four} alt="" />);
    act(() => latest().report(true));
    act(() => vi.advanceTimersByTime(CAROUSEL_MS * 3));
    expect(showing(container)).toBe(four[3]?.src);

    // The same component, a different post: two pictures instead of four.
    rerender(<Carousel items={[photo("x"), photo("y")]} alt="" />);
    expect(showing(container)).toBe("https://cdn.example/x.jpg");
  });

  it("does not turn while the card is off screen, and starts when it arrives", () => {
    const { container } = render(<Carousel items={four} alt="" />);
    act(() => latest().report(false));

    act(() => vi.advanceTimersByTime(CAROUSEL_MS * 4));
    expect(showing(container)).toBe(four[0]?.src);

    act(() => latest().report(true));
    act(() => vi.advanceTimersByTime(CAROUSEL_MS));
    expect(showing(container)).toBe(four[1]?.src);
  });

  it("stops turning when it leaves the screen again", () => {
    const { container } = render(<Carousel items={four} alt="" />);
    act(() => latest().report(true));
    act(() => vi.advanceTimersByTime(CAROUSEL_MS));
    expect(showing(container)).toBe(four[1]?.src);

    act(() => latest().report(false));
    act(() => vi.advanceTimersByTime(CAROUSEL_MS * 3));
    expect(showing(container)).toBe(four[1]?.src);
  });

  it("neither turns nor fills a line when the reader asked for less motion", () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
      media: "(prefers-reduced-motion: reduce)",
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    } as MediaQueryList);

    const { container } = render(<Carousel items={four} alt="" />);
    act(() => latest().report(true));
    act(() => vi.advanceTimersByTime(CAROUSEL_MS * 3));

    // The picture stays where it was, and nothing claims a turn that is not happening.
    expect(showing(container)).toBe(four[0]?.src);
    expect(container.innerHTML).not.toContain("animation");
  });

  it("turns without waiting for the observer when it is told to start", () => {
    const { container } = render(<Carousel items={four} alt="" autoStart />);
    act(() => vi.advanceTimersByTime(CAROUSEL_MS));
    expect(showing(container)).toBe(four[1]?.src);
  });

  it("loads every picture up front when it is asked to", () => {
    const { container } = render(<Carousel items={four} alt="" eager />);
    const loading = [...container.querySelectorAll("img")].map((img) =>
      img.getAttribute("loading"),
    );
    expect(loading).toEqual(["eager", "eager", "eager", "eager"]);
  });

  it("lazy-loads every picture, the first included, when no eager load is asked for", () => {
    const { container } = render(<Carousel items={four} alt="" />);
    const loading = [...container.querySelectorAll("img")].map((img) =>
      img.getAttribute("loading"),
    );
    expect(loading).toEqual(["lazy", "lazy", "lazy", "lazy"]);
  });

  it("offers both picture sizes and takes the display width it is given", () => {
    const withSmall: PreviewMedia[] = [
      { ...four[0]!, small: "https://cdn.example/a-small.webp" },
      four[1]!,
    ];
    const { container, rerender } = render(<Carousel items={withSmall} alt="" />);
    const first = container.querySelector("img");
    expect(first?.getAttribute("srcset")).toBe(
      "https://cdn.example/a-small.webp 1200w, https://cdn.example/a.jpg 1600w",
    );
    expect(first?.getAttribute("sizes")).toBe(CARD_IMAGE_SIZES);
    expect(container.querySelectorAll("img")[1]?.getAttribute("srcset")).toBeNull();

    rerender(<Carousel items={withSmall} alt="" sizes="300px" />);
    expect(container.querySelector("img")?.getAttribute("sizes")).toBe("300px");
  });

  it("draws one progress line per picture", () => {
    const { container } = render(<Carousel items={four} alt="" />);
    act(() => latest().report(true));
    expect(container.querySelectorAll(".rounded-full.h-\\[3px\\]").length).toBe(4);
  });
});
