import { useEffect, useState } from "react";

import { TWEETFOLIO_MARK_PATH } from "@/components/brand-icons";

/* The shortest time the splash stays up, counted from navigation start so a slow bundle does
 * not buy an extra second, and the longest the page waits for fonts before it goes. */
const MIN_VISIBLE_MS = 2000;
const MAX_WAIT_MS = 4000;
const FADE_MS = 450;

/* The water's top edge, one wave per layer. Each shape is wider than the logo's view box and
 * repeats on its own period, so sliding it by that period loops without a seam while the
 * level rises inside the clipped bird. */
const FRONT_WAVE = "M0 2 Q6 -2 12 2 T24 2 T36 2 T48 2 T60 2 T72 2 T84 2 T96 2 V70 H0 Z";
const BACK_WAVE = "M0 3 Q8 -1 16 3 T32 3 T48 3 T64 3 T80 3 T96 3 T112 3 T128 3 V70 H0 Z";

/**
 * The splash shown on a fresh visit: the bird mark fills from the feet up like a glass of
 * water, with a slow surface wave, and fades away once the page has hydrated and its fonts
 * are ready. It does not wait for window "load": below-the-fold pictures and clips can take
 * seconds to arrive and the page is already usable without them. Rendered in the root shell
 * so it is already in the server's HTML before any script runs; decorative and hidden from
 * assistive tech, which reads the archive underneath at once.
 */
export function BootLoader() {
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    let dead = false;
    let timer = 0;

    /* This effect runs only after hydration, so the mounted page is the first half of ready. */
    const fonts = document.fonts?.ready ?? Promise.resolve();
    /* Never hang on a font that does not arrive: the page underneath is ready. */
    const cap = new Promise<void>((resolve) => {
      window.setTimeout(resolve, MAX_WAIT_MS);
    });

    Promise.race([fonts.then(() => undefined), cap]).then(() => {
      if (dead) return;
      const wait = Math.max(0, MIN_VISIBLE_MS - performance.now());
      timer = window.setTimeout(() => {
        if (!dead) setLeaving(true);
      }, wait);
    });

    return () => {
      dead = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setGone(true), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  if (gone) return null;

  return (
    <div className="boot-loader" data-leaving={leaving} aria-hidden="true">
      <div className="boot-loader-inner">
        <svg className="boot-loader-bird" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <defs>
            <clipPath id="boot-loader-clip">
              <path d={TWEETFOLIO_MARK_PATH} clipRule="evenodd" />
            </clipPath>
          </defs>
          {/* The empty glass: the whole mark in a faint ink, so the level is read against it. */}
          <path
            d={TWEETFOLIO_MARK_PATH}
            fill="currentColor"
            fillOpacity="0.14"
            fillRule="evenodd"
            clipRule="evenodd"
          />
          <g clipPath="url(#boot-loader-clip)">
            <g className="boot-loader-fill">
              <path
                className="boot-loader-wave boot-loader-wave-back"
                d={BACK_WAVE}
                fill="currentColor"
              />
              <path className="boot-loader-wave" d={FRONT_WAVE} fill="currentColor" />
            </g>
          </g>
        </svg>
        <span className="boot-loader-word">tweetfolio</span>
      </div>
    </div>
  );
}
