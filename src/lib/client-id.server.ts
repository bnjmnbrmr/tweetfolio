/**
 * An opaque handle for the browser that made the request, to cap how many opens one client can
 * put into a day's counts.
 *
 * It is the address Cloudflare hands us, hashed together with the day and cut to 64 bits: it
 * cannot be turned back into an address, and yesterday's handle means nothing today. The address
 * itself is never stored; in D1 the daily handle sits next to its counter until the UTC day ends,
 * then the first call of the new day deletes it (see clicks.server.ts).
 */
const dayKey = (now: Date) => now.toISOString().slice(0, 10);

export async function clientHandle(now: Date = new Date()): Promise<string | null> {
  const address = await requestAddress();
  if (!address) return null;
  try {
    const bytes = new TextEncoder().encode(`${dayKey(now)}|${address}`);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)]
      .slice(0, 8)
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

/**
 * The address the edge saw. Loaded dynamically because `@tanstack/react-start/server` is
 * server-only: a static import would be pulled into the browser bundle by the server function's
 * module. Without any address (local dev, tests) the cap is simply not applied.
 */
async function requestAddress(): Promise<string | null> {
  try {
    const { getRequest, getRequestIP } = await import("@tanstack/react-start/server");
    const headers = getRequest().headers;
    return (
      headers.get("cf-connecting-ip") ??
      headers.get("x-real-ip") ??
      getRequestIP({ xForwardedFor: true }) ??
      null
    );
  } catch {
    return null;
  }
}
