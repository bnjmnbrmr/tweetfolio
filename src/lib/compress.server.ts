/**
 * Real re-encoding for the pictures published from /admin, through Cloudflare Images.
 *
 * Two ways in, because the two runtimes differ: an Images **binding** (`env.IMAGES`) takes raw bytes
 * and hands back encoded ones — that is the Workers route, and Cloudflare Pages does not accept the
 * binding in its Wrangler configuration. Pages Functions can still ask the same service while
 * fetching the source: a `fetch` with `cf.image` options comes back already resized and encoded, and
 * that is what runs on this deployment today. Both cost one transformation per picture.
 *
 * The pipeline used to host whatever X served — its `large` variant of the upload, already resized
 * but never re-compressed by us. With an Images binding the bytes are re-encoded once, on the way in,
 * and then never again: the site serves a plain file from jsDelivr, so the transformation costs
 * happen once per published picture instead of once per visit.
 *
 * What it does: caps the width, encodes to WebP at a fixed quality, strips metadata on the way. A
 * design screenshot at 1600px and quality 82 is legible and a fraction of the original. Each
 * picture is asked for twice: the 1600px file for large screens and a 1200px copy for cards on
 * narrow ones, so a phone picks the smaller file instead of reading the desktop one.
 *
 * What it will not do: touch a GIF (a re-encode would flatten the animation) or return a file that
 * came out bigger than the source (a small PNG encoded as lossy WebP can grow). In both cases, and
 * when no binding is configured, the caller keeps what it downloaded — a post must still publish.
 *
 * Billing: every call is one unique transformation. A fixed width and quality per size means two
 * transformations per published picture, and .info() is free, so a curated archive stays inside
 * the 5,000 free transformations a month.
 */
import { bindingsEnv } from "./bindings.server";
import { IMAGE_MAX_WIDTH, IMAGE_SMALL_WIDTH } from "./responsive";

/* The widths are owned by src/lib/responsive.ts, where the browser's `srcset` reads them too. */
export { IMAGE_MAX_WIDTH, IMAGE_SMALL_WIDTH };
/** High enough that UI text in a screenshot stays readable, low enough that the file drops. */
export const IMAGE_QUALITY = 82;

type Output = { response(): Response };

/** The part of the Images binding this module uses. */
type Handle = {
  transform(options: { width?: number; height?: number }): Handle;
  output(options: { format: string; quality?: number }): Promise<Output>;
};

/* `input.type` is used for the caller's decisions, not passed on: the binding detects the format
 * from the bytes themselves. */

type ImagesBinding = { input(stream: ReadableStream): Handle };

/** The account's Images binding, or null when this deployment was not given one. */
export function imagesBinding(): ImagesBinding | null {
  const env = (bindingsEnv() ?? {}) as Record<string, unknown>;
  const images = env["IMAGES"] as Partial<ImagesBinding> | null | undefined;
  return images && typeof images.input === "function" ? (images as ImagesBinding) : null;
}

/** The binding takes a stream, not bytes; one chunk is all a picture needs. */
function toStream(bytes: Uint8Array): ReadableStream {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

export type Encoded = { bytes: Uint8Array; extension: string };

/**
 * The picture as the image service returns it: fetched with transformation options, so the bytes
 * arrive already capped and encoded. Null whenever that did not happen — no entitlement, an error,
 * or a response that is not the WebP that was asked for — and the caller then downloads what X has.
 */
export async function fetchEncodedImage(
  url: string,
  width: number = IMAGE_MAX_WIDTH,
): Promise<Encoded | null> {
  try {
    const response = await fetch(url, {
      // A Workers-only fetch option; the runtime turns it into a transformation request.
      cf: { image: { width, quality: IMAGE_QUALITY, format: "webp" } },
      signal: AbortSignal.timeout(60_000),
    } as RequestInit);
    if (!response.ok) return null;
    // Asked for WebP, so anything else means the service did not transform this one. Hosting the
    // original bytes under a `.webp` name would serve a file the browser cannot decode.
    const type = (response.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
    if (type !== "image/webp") return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length > 0 ? { bytes, extension: "webp" } : null;
  } catch {
    return null;
  }
}

/**
 * The picture as it should be hosted, or null when the bytes already downloaded are the better file.
 */
export async function encodeImage(
  input: {
    bytes: Uint8Array;
    type: string;
  },
  width: number = IMAGE_MAX_WIDTH,
): Promise<Encoded | null> {
  const images = imagesBinding();
  if (!images) return null;
  if (input.type === "image/gif") return null;

  try {
    const result = await images
      .input(toStream(input.bytes))
      .transform({ width })
      .output({ format: "image/webp", quality: IMAGE_QUALITY });
    const bytes = new Uint8Array(await result.response().arrayBuffer());
    if (bytes.length === 0 || bytes.length >= input.bytes.length) return null;
    return { bytes, extension: "webp" };
  } catch {
    // A failed transformation is not a reason to lose the post: the source file is still a picture.
    return null;
  }
}
