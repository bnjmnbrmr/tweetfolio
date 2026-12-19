import { afterEach, describe, expect, it, vi } from "vitest";

import { attachBindings } from "@/lib/bindings.server";
import {
  IMAGE_MAX_WIDTH,
  IMAGE_QUALITY,
  IMAGE_SMALL_WIDTH,
  encodeImage,
  fetchEncodedImage,
  imagesBinding,
} from "@/lib/compress.server";

const bytes = (size: number, fill = 1) => new Uint8Array(size).fill(fill);

/** A body the test can hand to Response, without fighting Uint8Array's buffer typing. */
const body = (size: number, fill = 1) => bytes(size, fill).buffer as ArrayBuffer;

/** Stands in for env.IMAGES: records the calls and answers with `output`. */
function fakeImages(output: Uint8Array | Error) {
  const calls: { transform: unknown; output: unknown }[] = [];
  const handle = {
    transform: (options: unknown) => {
      calls.push({ transform: options, output: undefined });
      return handle;
    },
    output: async (options: unknown) => {
      calls.push({ transform: undefined, output: options });
      if (output instanceof Error) throw output;
      return { response: () => new Response(output.buffer as ArrayBuffer) };
    },
  };
  return {
    calls,
    binding: { input: () => handle },
  };
}

afterEach(() => {
  // Back to "whatever the host bound", so one test cannot leak a binding into the next.
  attachBindings(null);
  vi.unstubAllGlobals();
});

describe("fetchEncodedImage", () => {
  const stub = (response: Response | Error) =>
    vi.fn(async () => {
      if (response instanceof Error) throw response;
      return response;
    });

  it("asks the image service for a capped WebP and keeps it", async () => {
    const fetchMock = stub(
      new Response(bytes(2000, 3), { headers: { "content-type": "image/webp" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const encoded = await fetchEncodedImage("https://pbs.twimg.com/a.jpg?name=orig");
    expect(encoded?.extension).toBe("webp");
    expect(encoded?.bytes.length).toBe(2000);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      { cf: { image: Record<string, unknown> } },
    ];
    expect(url).toContain("name=orig");
    expect(init.cf.image).toMatchObject({
      width: IMAGE_MAX_WIDTH,
      quality: IMAGE_QUALITY,
      format: "webp",
    });
  });

  it("asks for a narrower file when given a width, for the small copy", async () => {
    const fetchMock = stub(
      new Response(bytes(900, 4), { headers: { "content-type": "image/webp" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const encoded = await fetchEncodedImage("https://pbs.twimg.com/a.jpg?name=orig", 800);
    expect(IMAGE_SMALL_WIDTH).toBe(1200);
    expect(encoded?.bytes.length).toBe(900);
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      { cf: { image: Record<string, unknown> } },
    ];
    expect(init.cf.image).toMatchObject({ width: 800, quality: IMAGE_QUALITY, format: "webp" });
  });

  it("refuses bytes that are not the WebP it asked for", async () => {
    vi.stubGlobal(
      "fetch",
      stub(new Response(body(2000), { headers: { "content-type": "image/jpeg" } })),
    );
    expect(await fetchEncodedImage("https://pbs.twimg.com/a.jpg")).toBeNull();
  });

  it("refuses an error, an empty answer, or a failed request", async () => {
    vi.stubGlobal("fetch", stub(new Response("nope", { status: 500 })));
    expect(await fetchEncodedImage("https://pbs.twimg.com/a.jpg")).toBeNull();

    vi.stubGlobal(
      "fetch",
      stub(new Response(body(0), { headers: { "content-type": "image/webp" } })),
    );
    expect(await fetchEncodedImage("https://pbs.twimg.com/a.jpg")).toBeNull();

    vi.stubGlobal("fetch", stub(new Error("network")));
    expect(await fetchEncodedImage("https://pbs.twimg.com/a.jpg")).toBeNull();
  });
});

describe("imagesBinding", () => {
  it("is null when the deployment was given no Images binding", () => {
    attachBindings({});
    expect(imagesBinding()).toBeNull();
    expect(attachBindings(null), "no env at all").toBeUndefined();
    expect(imagesBinding()).toBeNull();
  });
});

describe("encodeImage", () => {
  it("keeps the downloaded bytes when there is no binding", async () => {
    attachBindings({});
    expect(await encodeImage({ bytes: bytes(5000), type: "image/jpeg" })).toBeNull();
  });

  it("re-encodes to WebP at a capped width and a fixed quality", async () => {
    const images = fakeImages(bytes(3000, 2));
    attachBindings({ IMAGES: images.binding });

    const encoded = await encodeImage({ bytes: bytes(9000), type: "image/jpeg" });
    expect(encoded?.extension).toBe("webp");
    expect(encoded?.bytes.length).toBe(3000);
    expect(images.calls[0]?.transform).toEqual({ width: IMAGE_MAX_WIDTH });
    expect(images.calls[1]?.output).toEqual({ format: "image/webp", quality: IMAGE_QUALITY });
  });

  it("re-encodes at the width it is given, for the small copy", async () => {
    const images = fakeImages(bytes(1200, 5));
    attachBindings({ IMAGES: images.binding });

    const encoded = await encodeImage({ bytes: bytes(9000), type: "image/jpeg" }, 800);
    expect(encoded?.extension).toBe("webp");
    expect(images.calls[0]?.transform).toEqual({ width: 800 });
    expect(images.calls[1]?.output).toEqual({ format: "image/webp", quality: IMAGE_QUALITY });
  });

  it("keeps the source when the re-encode came out bigger", async () => {
    attachBindings({ IMAGES: fakeImages(bytes(12_000)).binding });
    expect(await encodeImage({ bytes: bytes(9000), type: "image/png" })).toBeNull();
  });

  it("never flattens a GIF", async () => {
    const images = fakeImages(bytes(100));
    attachBindings({ IMAGES: images.binding });
    expect(await encodeImage({ bytes: bytes(9000), type: "image/gif" })).toBeNull();
    expect(images.calls).toEqual([]);
  });

  it("keeps the source when the transformation fails", async () => {
    attachBindings({ IMAGES: fakeImages(new Error("9422")).binding });
    expect(await encodeImage({ bytes: bytes(9000), type: "image/jpeg" })).toBeNull();
  });

  it("ignores an empty answer", async () => {
    attachBindings({ IMAGES: fakeImages(bytes(0)).binding });
    expect(await encodeImage({ bytes: bytes(9000), type: "image/jpeg" })).toBeNull();
  });
});
