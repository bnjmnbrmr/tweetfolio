/**
 * Whether a clip may start on its own without the phone handing it to the full-screen player.
 *
 * Every browser on an iPhone is WebKit, and an in-app web view can be built with inline playback
 * turned off. There `play()` opens the system player no matter what the markup asks for, so a
 * muted clip that starts on scroll would take the whole screen without a tap. The
 * `-webkit-video-playable-inline` query is WebKit's own test for that setting; other engines do
 * not know it, play inline either way, and are left alone.
 */
export function canAutoplayInline(env: {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  inlinePlayable: boolean;
}): boolean {
  const ios =
    /iP(hone|ad|od)/.test(env.userAgent) ||
    /iP(hone|ad|od)/.test(env.platform) ||
    (env.platform === "MacIntel" && env.maxTouchPoints > 1);
  return !ios || env.inlinePlayable;
}

/** The browser's answer for the clip in hand; called only in the browser. */
export function canAutoplayClip(): boolean {
  return canAutoplayInline({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    inlinePlayable:
      typeof window.matchMedia === "function" &&
      window.matchMedia("(-webkit-video-playable-inline)").matches,
  });
}
