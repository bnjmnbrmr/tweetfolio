import { afterEach, describe, expect, it, vi } from "vitest";

import { attachBindings } from "@/lib/bindings.server";
import { mediaCdnUrl } from "@/lib/media-path";
import { forgetDataSource } from "@/lib/notion-source.server";
import { parsePreview, serializePreview, type Preview } from "@/lib/preview-record";
import { PREVIEW_CHAR_LIMIT } from "@/lib/publish.server";
import { IMAGE_SMALL_WIDTH } from "@/lib/responsive";
import {
  encodeSmallInCloudflare,
  fillSmallCopies,
  missingSmallCopies,
  scanSmallCopies,
  webpSize,
} from "@/lib/small-copies.server";

const SOURCE_ID = "2f26ee68-df30-4251-aad4-8ddc420cba3d";
const schema = {
  id: SOURCE_ID,
  properties: {
    Name: { type: "title" },
    Link: { type: "url" },
    Preview: { type: "rich_text" },
  },
};
const folder = "media/studio/777";
const link = "https://x.com/studio/status/777";

const hosted = (name: string) => mediaCdnUrl(`${folder}/${name}`);
const photo = (src: string, small?: string) => ({
  type: "photo" as const,
  src,
  poster: null,
  width: 1600,
  height: 1200,
  ...(small ? { small } : {}),
});
const card = (items: Preview["items"]): Preview => ({
  items,
  authorName: "Studio",
  authorHandle: "studio",
  avatar: "https://pbs.twimg.com/avatar.jpg",
  date: "2026-01-02T00:00:00.000Z",
});
const pageFor = (id: string, url: string, preview: Preview) => ({
  id,
  properties: {
    Link: { type: "url", url },
    Preview: { type: "rich_text", rich_text: [{ plain_text: serializePreview(preview) }] },
  },
});

type Call = { method: string; url: string; body: Record<string, unknown> | null };

function stub(options: { pages?: unknown[]; page?: unknown; tree?: string[] }) {
  const calls: Call[] = [];
  const json = (value: unknown) =>
    new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const body =
        typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ method, url, body });
      if (url === `https://api.notion.com/v1/data_sources/${SOURCE_ID}`) return json(schema);
      if (url === `https://api.notion.com/v1/data_sources/${SOURCE_ID}/query`) {
        return json({ results: options.pages ?? [], has_more: false });
      }
      if (url.startsWith("https://api.notion.com/v1/pages/")) {
        if (method === "PATCH") return json({ id: url.split("/").at(-1) });
        return json(options.page ?? {});
      }
      if (url.startsWith("https://api.github.com/repos/")) {
        if (url.endsWith("/git/ref/heads/main")) return json({ object: { sha: "head" } });
        if (url.endsWith("/git/commits/head")) return json({ tree: { sha: "tree0" } });
        if (url.endsWith("/git/trees/tree0?recursive=1")) {
          return json({
            tree: (options.tree ?? []).map((path) => ({ path, type: "blob" })),
            truncated: false,
          });
        }
        if (url.endsWith("/git/blobs")) return json({ sha: "blob" });
        if (url.endsWith("/git/trees")) return json({ sha: "tree1" });
        if (url.endsWith("/git/commits")) return json({ sha: "commit1" });
        if (url.endsWith("/git/refs/heads/main")) return json({});
      }
      throw new Error(`unexpected fetch ${method} ${url}`);
    }),
  );
  return calls;
}

function env() {
  vi.stubEnv("NOTION_API_KEY", "test-notion");
  vi.stubEnv("NOTION_DATA_SOURCE_ID", SOURCE_ID);
  vi.stubEnv("GITHUB_TOKEN", "test-github");
  forgetDataSource();
}

const notionPatch = (calls: Call[]) =>
  calls.find((call) => call.method === "PATCH" && call.url.includes("api.notion.com"));

function savedPreview(calls: Call[]): string {
  const patch = notionPatch(calls);
  const properties = patch?.body?.["properties"] as
    Record<string, { rich_text: { text: { content: string } }[] }> | undefined;
  return properties?.["Preview"]?.rich_text[0]?.text.content ?? "";
}

afterEach(() => {
  attachBindings(null);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  forgetDataSource();
});

describe("missingSmallCopies", () => {
  it("names pictures with no small copy, and ignores clips and foreign addresses", () => {
    const preview = card([
      photo(hosted("1-photo-11111111.webp")),
      photo(hosted("2-photo-22222222.webp"), hosted("2-small-33333333.webp")),
      {
        type: "video",
        src: hosted("video-44444444.mp4"),
        poster: hosted("poster-55555555.jpg"),
        width: 16,
        height: 9,
      },
      photo("https://pbs.twimg.com/media/a.jpg"),
    ]);
    expect(missingSmallCopies(preview)).toEqual([0]);
  });

  it("leaves out pictures already at or below 1200px, but not the 4:3 unknown-size fallback", () => {
    const preview = card([
      { ...photo(hosted("narrow-11111111.webp")), width: 1120, height: 1586 },
      { ...photo(hosted("edge-22222222.webp")), width: 1200, height: 1600 },
      { ...photo(hosted("wide-33333333.webp")), width: 1201, height: 1600 },
      { ...photo(hosted("unknown-44444444.webp")), width: 4, height: 3 },
    ]);
    expect(missingSmallCopies(preview)).toEqual([2, 3]);
  });
});

describe("scanSmallCopies", () => {
  it("lists only rows whose pictures still lack a small copy", async () => {
    env();
    const missing = card([photo(hosted("1-photo-aaaaaaaa.webp"))]);
    const done = card([photo(hosted("photo-bbbbbbbb.webp"), hosted("small-cccccccc.webp"))]);
    const clip = card([
      {
        type: "video",
        src: hosted("video-dddddddd.mp4"),
        poster: hosted("poster-eeeeeeee.jpg"),
        width: 16,
        height: 9,
      },
    ]);
    stub({
      pages: [
        pageFor("page-1", "https://x.com/studio/status/777", missing),
        pageFor("page-2", "https://x.com/studio/status/778", done),
        pageFor("page-3", "https://x.com/studio/status/779", clip),
      ],
    });

    await expect(scanSmallCopies()).resolves.toEqual({
      posts: [{ id: "777", pageId: "page-1", link, photos: 1 }],
      photos: 1,
      entries: 3,
    });
  });
});

describe("fillSmallCopies", () => {
  it("makes the copies, commits them beside the photos, then writes them into the row", async () => {
    env();
    const preview = card([
      photo(hosted("1-photo-11111111.webp")),
      photo(hosted("2-photo-22222222.webp")),
    ]);
    const calls = stub({ page: pageFor("page-1", link, preview) });
    const asked: string[] = [];
    let made = 0;
    const result = await fillSmallCopies({ id: "777", pageId: "page-1" }, async (mainPath) => {
      asked.push(mainPath);
      made += 1;
      return { bytes: new Uint8Array(12).fill(made), extension: "webp" };
    });

    expect(result).toMatchObject({
      id: "777",
      link,
      made: 2,
      reused: 0,
      skipped: 0,
      failed: [],
      commits: 1,
      updated: true,
    });
    expect(asked).toEqual([`${folder}/1-photo-11111111.webp`, `${folder}/2-photo-22222222.webp`]);

    const blobs = calls.filter((call) => call.method === "POST" && call.url.endsWith("/git/blobs"));
    expect(blobs).toHaveLength(2);
    const commit = calls.find(
      (call) => call.method === "POST" && call.url.endsWith("/git/commits"),
    );
    expect(commit?.body?.["message"]).toBe(`Add small copies for ${link}`);
    const tree = calls.find((call) => call.method === "POST" && call.url.endsWith("/git/trees"));
    const paths = (tree?.body?.["tree"] as { path: string }[]).map((entry) => entry.path);
    expect(paths).toHaveLength(2);
    for (const path of paths) {
      expect(path).toMatch(/^media\/studio\/777\/[12]-small-[0-9a-f]{8}\.webp$/);
    }

    const patch = notionPatch(calls);
    expect(patch?.url).toBe("https://api.notion.com/v1/pages/page-1");
    expect(Object.keys((patch?.body?.["properties"] as object) ?? {})).toEqual(["Preview"]);
    const saved = parsePreview(savedPreview(calls));
    expect(saved?.items.map((item) => item.small)).toEqual([
      expect.stringMatching(/\/media\/studio\/777\/1-small-[0-9a-f]{8}\.webp$/),
      expect.stringMatching(/\/media\/studio\/777\/2-small-[0-9a-f]{8}\.webp$/),
    ]);
    expect(saved?.avatar).toBe("https://pbs.twimg.com/avatar.jpg");
    // Files go up before the row names them.
    const firstBlob = calls.findIndex((call) => call.url.endsWith("/git/blobs"));
    const patchIndex = calls.findIndex(
      (call) => call.method === "PATCH" && call.url.includes("api.notion.com"),
    );
    expect(patchIndex).toBeGreaterThan(firstBlob);
  });

  it("reuses a small file already committed for that picture instead of making another", async () => {
    env();
    const calls = stub({
      page: pageFor("page-1", link, card([photo(hosted("photo-11111111.webp"))])),
      tree: [`${folder}/small-deadbeef.webp`],
    });
    const makeSmall = vi.fn();
    const result = await fillSmallCopies({ id: "777", pageId: "page-1" }, makeSmall);

    expect(makeSmall).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      made: 0,
      reused: 1,
      skipped: 0,
      failed: [],
      commits: 0,
      updated: true,
    });
    expect(calls.some((call) => call.url.endsWith("/git/blobs"))).toBe(false);
    expect(parsePreview(savedPreview(calls))?.items[0]?.small).toBe(
      `${mediaCdnUrl(folder)}/small-deadbeef.webp`,
    );
  });

  it("skips a picture that would not get smaller and changes nothing when none was added", async () => {
    env();
    const calls = stub({
      page: pageFor("page-1", link, card([photo(hosted("photo-11111111.webp"))])),
    });
    const result = await fillSmallCopies({ id: "777", pageId: "page-1" }, async () => null);

    expect(result).toMatchObject({
      made: 0,
      reused: 0,
      skipped: 1,
      failed: [],
      commits: 0,
      updated: false,
    });
    expect(notionPatch(calls)).toBeUndefined();
    expect(calls.some((call) => call.url.endsWith("/git/blobs"))).toBe(false);
  });

  it("reports a failed picture and still fills the others", async () => {
    env();
    const calls = stub({
      page: pageFor(
        "page-1",
        link,
        card([photo(hosted("1-photo-11111111.webp")), photo(hosted("2-photo-22222222.webp"))]),
      ),
    });
    let turn = 0;
    const result = await fillSmallCopies({ id: "777", pageId: "page-1" }, async () => {
      turn += 1;
      if (turn === 1) throw new Error("the image service said no");
      return { bytes: new Uint8Array(9).fill(9), extension: "webp" };
    });

    expect(result.made).toBe(1);
    expect(result.failed).toEqual([{ picture: 1, reason: "the image service said no" }]);
    expect(result.updated).toBe(true);
    const saved = parsePreview(savedPreview(calls));
    expect(saved?.items[0]?.small).toBeUndefined();
    expect(saved?.items[1]?.small).toMatch(/\/2-small-[0-9a-f]{8}\.webp$/);
  });

  it("refuses to patch a row whose record would pass Notion's limit, and commits nothing", async () => {
    env();
    const longFolder = `media/${"a".repeat(850)}/777`;
    const src = mediaCdnUrl(`${longFolder}/photo-12345678.webp`);
    const before = serializePreview(card([photo(src)]));
    expect(before.length).toBeLessThanOrEqual(PREVIEW_CHAR_LIMIT);
    const calls = stub({ page: pageFor("page-1", link, card([photo(src)])) });

    await expect(
      fillSmallCopies({ id: "777", pageId: "page-1" }, async () => ({
        bytes: new Uint8Array(3).fill(1),
        extension: "webp",
      })),
    ).rejects.toThrow(/Preview property/);
    expect(calls.some((call) => call.url.endsWith("/git/blobs"))).toBe(false);
    expect(notionPatch(calls)).toBeUndefined();
  });

  it("refuses a row that now belongs to another post", async () => {
    env();
    stub({ page: pageFor("page-1", link, card([photo(hosted("photo-11111111.webp"))])) });
    await expect(
      fillSmallCopies({ id: "888", pageId: "page-1" }, async () => null),
    ).rejects.toThrow(/different post/);
  });
});

/** A WebP file with a real header for the size check and padding where the picture would be. */
function fakeWebp(width: number, height: number, extraBytes: number): Uint8Array {
  const bytes = new Uint8Array(30 + extraBytes);
  const ascii = (text: string, at: number) =>
    bytes.set(
      [...text].map((character) => character.charCodeAt(0)),
      at,
    );
  ascii("RIFF", 0);
  ascii("WEBP", 8);
  ascii("VP8 ", 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, 10 + extraBytes, true);
  bytes.set([0x9d, 0x01, 0x2a], 23);
  view.setUint16(26, width, true);
  view.setUint16(28, height, true);
  return bytes;
}

describe("webpSize", () => {
  it("reads a VP8 file's dimensions and refuses bytes that are not WebP", () => {
    expect(webpSize(fakeWebp(1600, 2000, 10))).toEqual({ width: 1600, height: 2000 });
    expect(webpSize(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(webpSize(new Uint8Array(40))).toBeNull();
  });

  it("reads the canvas of an extended VP8X file and the packed size of a VP8L file", () => {
    const extended = new Uint8Array(30);
    const ascii = (bytes: Uint8Array, text: string, at: number) =>
      bytes.set(
        [...text].map((character) => character.charCodeAt(0)),
        at,
      );
    ascii(extended, "RIFF", 0);
    ascii(extended, "WEBP", 8);
    ascii(extended, "VP8X", 12);
    extended[24] = 1199 & 0xff;
    extended[25] = (1199 >> 8) & 0xff;
    extended[26] = 0;
    extended[27] = 1499 & 0xff;
    extended[28] = (1499 >> 8) & 0xff;
    extended[29] = 0;
    expect(webpSize(extended)).toEqual({ width: 1200, height: 1500 });

    const lossless = new Uint8Array(30);
    ascii(lossless, "RIFF", 0);
    ascii(lossless, "WEBP", 8);
    ascii(lossless, "VP8L", 12);
    lossless[20] = 0x2f;
    const bits = (1199 & 0x3fff) | ((1499 & 0x3fff) << 14);
    new DataView(lossless.buffer).setUint32(21, bits >>> 0, true);
    expect(webpSize(lossless)).toEqual({ width: 1200, height: 1500 });
  });
});

describe("encodeSmallInCloudflare", () => {
  const mainPath = "media/studio/777/photo-11111111.webp";
  const raw = `https://raw.githubusercontent.com/thisisbremlo/tweetfolio/main/${mainPath}`;

  const image = (bytes: Uint8Array) =>
    new Response(bytes.buffer as ArrayBuffer, { headers: { "content-type": "image/webp" } });

  /** Stands in for env.IMAGES: answers with `output` whatever it was asked. */
  function fakeImages(output: Uint8Array) {
    const handle = {
      transform: () => handle,
      output: async () => ({ response: () => new Response(output.buffer as ArrayBuffer) }),
    };
    return { input: () => handle };
  }

  it("asks the service for a 1200px copy of the hosted file and keeps it when it is smaller", async () => {
    attachBindings({});
    const main = fakeWebp(1600, 2000, 2000);
    const small = fakeWebp(1200, 1500, 500);
    const calls: { url: string; width?: number }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        const width = (init as { cf?: { image?: { width?: number } } } | undefined)?.cf?.image
          ?.width;
        calls.push(width === undefined ? { url } : { url, width });
        return image(width === IMAGE_SMALL_WIDTH ? small : main);
      }),
    );

    const result = await encodeSmallInCloudflare(mainPath);
    expect(result?.extension).toBe("webp");
    expect(result?.bytes.length).toBe(small.length);
    expect(calls).toEqual([{ url: raw }, { url: raw, width: IMAGE_SMALL_WIDTH }]);
  });

  it("fails with a reason when the service hands back the full-size picture both ways", async () => {
    attachBindings({});
    const main = fakeWebp(1600, 2000, 2000);
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        calls.push(String(input));
        // The service ignores the resize and answers with the main file at its full width.
        return image(main);
      }),
    );

    await expect(encodeSmallInCloudflare(mainPath)).rejects.toThrow(/resized WebP/);
    expect(calls.filter((url) => url.includes("jsdelivr"))).toHaveLength(1);
  });

  it("fails when the service returns a narrower file that is still wider than 1200px", async () => {
    attachBindings({});
    const main = fakeWebp(1600, 2000, 2000);
    const half = fakeWebp(1500, 1875, 100);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const width = (init as { cf?: { image?: { width?: number } } } | undefined)?.cf?.image
          ?.width;
        if (String(input).includes("jsdelivr") && width === IMAGE_SMALL_WIDTH) {
          return image(half);
        }
        return image(width === IMAGE_SMALL_WIDTH ? half : main);
      }),
    );

    await expect(encodeSmallInCloudflare(mainPath)).rejects.toThrow(/resized WebP/);
  });

  it("uses the Images binding when the deployment has one, without fetching through cf.image", async () => {
    const main = fakeWebp(1600, 2000, 2000);
    const small = fakeWebp(1200, 1500, 500);
    attachBindings({ IMAGES: fakeImages(small) });
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        calls.push(String(input));
        return image(main);
      }),
    );

    const result = await encodeSmallInCloudflare(mainPath);
    expect(result?.bytes.length).toBe(small.length);
    expect(calls).toEqual([raw]);
  });

  it("treats a binding answer that is not smaller as a skip", async () => {
    const main = fakeWebp(1600, 2000, 2000);
    attachBindings({ IMAGES: fakeImages(fakeWebp(1200, 1500, 5000)) });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => image(main)),
    );

    expect(await encodeSmallInCloudflare(mainPath)).toBeNull();
  });

  it("skips a picture that is already narrow enough and did not get smaller", async () => {
    attachBindings({});
    const main = fakeWebp(1120, 1586, 500);
    const bigger = fakeWebp(1120, 1586, 900);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
        const width = (init as { cf?: { image?: { width?: number } } } | undefined)?.cf?.image
          ?.width;
        return image(width === IMAGE_SMALL_WIDTH ? bigger : main);
      }),
    );

    expect(await encodeSmallInCloudflare(mainPath)).toBeNull();
  });
});
