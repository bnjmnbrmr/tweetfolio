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

/** The parts of the Network Information API this site reads, where a browser has them. */
export type ConnectionHints = { saveData?: boolean; effectiveType?: string };

/**
 * True when the browser says the connection is metered or slow enough that a clip should stay on
 * its poster instead of loading on its own. A browser without the API answers false.
 */
export function connectionSavesData(connection: ConnectionHints | null | undefined): boolean {
  if (!connection) return false;
  if (connection.saveData === true) return true;
  return /^(slow-2g|2g|3g)$/i.test(connection.effectiveType ?? "");
}

type NavigatorWithConnection = Navigator & { connection?: ConnectionHints | null };

/**
 * Whether a clip may start on its own while scrolling: inline playback is allowed, and the reader
 * is not asking to save data on a slow connection. A tap on the list's peek is not this: that is
 * the reader asking for the clip and plays whatever the connection says.
 */
export function shouldAutoplayClip(): boolean {
  return (
    canAutoplayClip() && !connectionSavesData((navigator as NavigatorWithConnection).connection)
  );
}
