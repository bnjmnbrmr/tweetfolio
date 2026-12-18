/** Cubic ease-in-out: quick through the middle, soft at both ends. */
export function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * How long a glide takes. Short hops stay brisk, long ones take their time, and the whole trip
 * is capped just over a second: it has to feel like travel, not like lag.
 */
export function scrollDuration(distance: number): number {
  return Math.round(Math.min(1100, Math.max(380, 240 + Math.sqrt(Math.max(0, distance)) * 12)));
}

type ScrollOptions = {
  /** The reader asked for less motion: jump straight there with no animation. */
  reduce: boolean;
  /** Runs once the card is on screen, whether the glide finished or the reader took over. */
  onDone: () => void;
};

const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/**
 * Glide the page until the card rests in the middle of the screen, then report back.
 *
 * The browser's own `scrollIntoView({ behavior: "smooth" })` is not used because a roll can
 * widen the wall: when more cards mount above the target, or the next page loads while passing
 * the bottom, the card moves and a native jump does not follow it. Re-reading the card's place
 * every frame keeps the landing true. A wheel, touch or scroll key from the reader stops the
 * glide at once; the card stays lit and the reader keeps control of the page.
 *
 * Returns a cleanup that stops the glide without calling onDone.
 */
export function smoothScrollTo(target: HTMLElement, { reduce, onDone }: ScrollOptions): () => void {
  if (reduce || typeof window.requestAnimationFrame !== "function") {
    target.scrollIntoView({ block: "center" });
    onDone();
    return () => {};
  }

  const viewportHeight = () => window.innerHeight || document.documentElement.clientHeight || 0;
  const maxScroll = () => {
    const root = document.scrollingElement ?? document.documentElement;
    return Math.max(0, root.scrollHeight - viewportHeight());
  };
  /* Where the page has to sit for the card to rest in the middle of the screen. A card taller
   * than the viewport keeps its top at the top edge so the reader starts at its beginning. */
  const place = () => {
    const rect = target.getBoundingClientRect();
    const rest = Math.max(0, (viewportHeight() - rect.height) / 2);
    return Math.min(maxScroll(), Math.max(0, window.scrollY + rect.top - rest));
  };

  const startY = window.scrollY;
  const destination = place();
  const distance = Math.abs(destination - startY);
  if (distance < 2) {
    window.scrollTo(0, destination);
    onDone();
    return () => {};
  }

  const duration = scrollDuration(distance);
  const startTime = performance.now();
  let frame = 0;
  let stopped = false;
  let settled = false;

  const detach = () => {
    window.removeEventListener("wheel", interrupt);
    window.removeEventListener("touchstart", interrupt);
    window.removeEventListener("keydown", onKey);
  };
  const finish = () => {
    if (settled) return;
    settled = true;
    detach();
  };
  /* The reader takes over: stop gliding, keep the card as the destination they signed up for. */
  const interrupt = () => {
    if (stopped || settled) return;
    stopped = true;
    if (frame) cancelAnimationFrame(frame);
    finish();
    onDone();
  };
  const onKey = (event: KeyboardEvent) => {
    if (SCROLL_KEYS.has(event.key)) interrupt();
  };

  const step = (now: number) => {
    if (stopped) return;
    const progress = Math.min(1, Math.max(0, (now - startTime) / duration));
    window.scrollTo(0, startY + (place() - startY) * easeInOut(progress));
    if (progress < 1) {
      frame = requestAnimationFrame(step);
      return;
    }
    window.scrollTo(0, place());
    finish();
    onDone();
  };

  window.addEventListener("wheel", interrupt, { passive: true });
  window.addEventListener("touchstart", interrupt, { passive: true });
  window.addEventListener("keydown", onKey);
  frame = requestAnimationFrame(step);

  return () => {
    stopped = true;
    if (frame) cancelAnimationFrame(frame);
    finish();
  };
}
