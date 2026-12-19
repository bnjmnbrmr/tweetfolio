import { useEffect, useRef, useState } from "react";

import { Img } from "@/components/media";
import { activeIndex, CAROUSEL_MS } from "@/lib/carousel";
import type { PreviewMedia } from "@/lib/preview-record";
import { CARD_IMAGE_SIZES, photoSrcSet } from "@/lib/responsive";

/**
 * A post that carries several pictures, turned on its own.
 *
 * Two rules live here rather than in the card that draws it, because both are easy to get wrong and
 * hard to notice:
 *
 * 1. The index belongs to the pictures in hand. React reuses a card component for whatever post
 *    lands in the same slot, so a carousel that was on its fourth picture would otherwise keep
 *    index 3 on a post with two, and the frame would draw nothing at all. The index is therefore
 *    clamped while rendering, and reset whenever the picture list changes.
 * 2. It only turns while it is on screen. A wall of a hundred cards must not run a hundred
 *    intervals into a viewport none of them are in; the observer switches the turn on and off.
 *
 * Reduced motion means no turning at all: the first picture stays and the lines sit still.
 *
 * The duration and the index clamp are in src/lib/carousel.ts, so this file exports a component and
 * nothing else — a hot update then replaces the component without touching the constants.
 */
/**
 * The carousel's progress: one line per picture, side by side, the active one filling over its
 * turn and the ones behind it full. A line, not a counter, because the reader should see at a
 * glance how much is left to look at.
 */
function CarouselLines({
  count,
  active,
  running,
}: {
  count: number;
  active: number;
  running: boolean;
}) {
  return (
    <div className="carousel-lines pointer-events-none absolute inset-x-2 top-2 flex gap-1">
      {Array.from({ length: count }, (_, index) => (
        <span
          key={index}
          className="carousel-line-track h-[3px] flex-1 overflow-hidden rounded-full bg-foreground/30"
        >
          {/* The key carries whether the carousel is running: when it starts, the active line is
              mounted fresh, so it restarts from zero together with the timer instead of finishing
              early while the card was off screen. */}
          <span
            key={`${index}-${index === active ? (running ? "run" : "idle") : "still"}`}
            className="block h-full origin-left rounded-full bg-foreground"
            style={
              index < active
                ? { width: "100%" }
                : index === active && running
                  ? { animation: `carousel-line ${CAROUSEL_MS}ms linear forwards` }
                  : { width: "0%" }
            }
          />
        </span>
      ))}
      <span className="sr-only">
        {active + 1} of {count}
      </span>
    </div>
  );
}

export function Carousel({
  items,
  alt,
  ms = CAROUSEL_MS,
  autoStart = false,
  eager = false,
  sizes = CARD_IMAGE_SIZES,
}: {
  items: PreviewMedia[];
  alt: string;
  ms?: number;
  /** The display width of the frame, for the browser's choice between the picture's two files. */
  sizes?: string;
  /**
   * Turn without asking the observer. A panel that only exists while the pointer is on it is
   * on screen by definition, and a fixed element that appears under the cursor can miss the
   * observer's first callback — the hover preview has no wall to be off screen behind.
   */
  autoStart?: boolean;
  /** Load every picture up front, so the next one is not fetched at its turn. A hover preview or
   *  a peek shows every picture in turn at once, so it asks for this; a card on the wall lazy-loads
   *  its pictures like any other image, including the first. */
  eager?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [inView, setInView] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const count = items.length;
  const active = activeIndex(index, count);
  // The pictures themselves, not the post's id: this is a different set of pictures, start over.
  const signature = items.map((item) => item.src).join("\n");

  useEffect(() => {
    setIndex(0);
  }, [signature]);

  useEffect(() => {
    if (autoStart) {
      setInView(true);
      return;
    }
    const el = frameRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      // No observer (an old browser, or a test that did not provide one): showing every picture in
      // turn is still better than a frame that never moves.
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => setInView(entries.some((entry) => entry.isIntersecting)),
      {
        /* A tenth, not a quarter: the first row under the fold is cut in half by it, and a carousel
         * that waits for more of itself is one the reader is already looking at, frozen. */
        threshold: 0.1,
      },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [signature, autoStart]);

  /* Reduced motion belongs to the whole carousel, not just to the timer: a still picture whose bar
   * keeps filling claims a turn that is not happening. "Running" therefore covers both, and the
   * lines read the same flag the timer does. */
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener?.("change", sync);
    return () => query.removeEventListener?.("change", sync);
  }, []);

  const running = (autoStart || inView) && count > 1 && !reduced;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % count), ms);
    return () => window.clearInterval(timer);
  }, [running, count, ms]);

  const frame = items[0];
  return (
    /* The frame is sized by the first picture and later ones fill it, so the wall keeps its rhythm
     * instead of every slide changing the card's height. */
    <div
      ref={frameRef}
      className="relative"
      style={frame ? { aspectRatio: `${frame.width} / ${frame.height}` } : undefined}
    >
      {items.map((item, position) => (
        <Img
          key={item.src}
          src={item.src}
          alt={position === 0 ? alt : ""}
          loading={eager ? "eager" : "lazy"}
          srcSet={photoSrcSet(item)}
          sizes={sizes}
          data-active={position === active || undefined}
          /* Every picture is stacked in the same box and only its opacity changes. Moving the
           * one on show in and out of the flow mid-transition is what made a browser paint the
           * outgoing picture over the incoming one; the frame's aspect ratio already holds the
           * height, so nothing needs to be in flow at all.
           *
           * The turn is a short dissolve, not a long one: the picture leaving is gone in a blink
           * and the next settles in over a little longer. Equal halves would hold both at half
           * strength in the middle, which reads as a smeared frame rather than a change. */
          className={`absolute inset-0 block h-full w-full object-cover transition-opacity ${
            position === active
              ? "opacity-100 duration-200 ease-out"
              : "opacity-0 duration-100 ease-in"
          }`}
        />
      ))}
      <CarouselLines count={count} active={active} running={running} />
    </div>
  );
}
