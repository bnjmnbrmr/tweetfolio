import { afterEach, describe, expect, it, vi } from "vitest";

import { forgetDataSource } from "@/lib/notion-source.server";
import {
  ensureContentProperty,
  ensureNoTextProperty,
  existingPages,
  fetchPost,
  pageParent,
  planOption,
  POST_TEXT_LIMIT,
  PREVIEW_CHAR_LIMIT,
  previewContent,
  publish,
  rowProperties,
  titleFor,
  type DataSource,
  type NotionPage,
} from "@/lib/publish.server";
import { type Preview, parsePreview, serializePreview } from "@/lib/preview-record";

const photo = (src: string) => ({
  type: "photo" as const,
  src,
  poster: null,
  width: 1200,
  height: 800,
});

const card = (items: Preview["items"], authorName = "Studio"): Preview => ({
  items,
  authorName,
  authorHandle: "studio",
  avatar: null,
  date: "2024-05-03T09:00:00.000Z",
});

/** What a full carousel of hosted pictures actually looks like. */
const hosted = (position: number) =>
  photo(
    `https://cdn.jsdelivr.net/gh/thisisbremlo/tweetfolio@main/media/studio/1893456789012345678/${position}-photo-9f2c1a4b.jpg`,
  );

const source: DataSource = {
  id: "2f26ee68-df30-4251-aad4-8ddc420cba3d",
  title: "Name",
  link: "Link",
  preview: "Preview",
  content: "Content",
  category: "Category",
  tags: "Tags",
  date: "Added date",
  options: { categories: ["UI", "Motion"], tags: ["Minimal", "Bold"] },
};

const row = (overrides: Partial<Parameters<typeof rowProperties>[0]> = {}) =>
  rowProperties({
    source,
    handle: "studio",
    link: "https://x.com/studio/status/123",
    preview: '{"items":[]}',
    text: "A quiet onboarding flow",
    now: new Date("2026-12-06T23:30:00.000Z"),
    ...overrides,
  });

describe("planOption", () => {
  it("trims the name and collapses the spaces inside it", () => {
    expect(planOption([], "  Motion   design ")).toEqual({ name: "Motion design", created: true });
  });

  it("reuses an option the column already has, whatever the case", () => {
    expect(planOption(["UI", "Motion"], "ui")).toEqual({ name: "UI", created: false });
  });

  it("refuses a name that is empty or longer than Notion keeps", () => {
    expect(() => planOption([], "   ")).toThrow(/name/);
    expect(() => planOption([], "x".repeat(101))).toThrow(/100/);
  });
});

describe("titleFor", () => {
  it("names the row after the handle, with one @ whether or not X gave one", () => {
    expect(titleFor("studio", "words")).toBe("@studio");
    expect(titleFor("@studio", "words")).toBe("@studio");
  });

  it("falls back to the words when the author could not be read", () => {
    expect(titleFor("", "A quiet onboarding flow")).toBe("A quiet onboarding flow");
  });

  it("keeps a long fallback title within Notion's rich-text ceiling", () => {
    expect(titleFor("", "a".repeat(2500))).toHaveLength(POST_TEXT_LIMIT);
  });
});

describe("rowProperties", () => {
  it("puts the handle in the title and the words in the content column", () => {
    const properties = row();
    const name = (properties["Name"] as { title: { text: { content: string } }[] }).title;
    expect(name[0]?.text.content).toBe("@studio");
    expect(properties["Content"]).toEqual({
      rich_text: [{ type: "text", text: { content: "A quiet onboarding flow" } }],
    });
  });

  it("writes the day the row was made, as a UTC date", () => {
    expect(row()["Added date"]).toEqual({ date: { start: "2026-12-06" } });
  });

  it("keeps the date an existing row already carries, and fills a missing one", () => {
    expect(row({ previousDate: "2026-01-02" })["Added date"]).toBeUndefined();
    expect(row({ previousDate: null })["Added date"]).toEqual({ date: { start: "2026-12-06" } });
    expect(row({ previousDate: "   " })["Added date"]).toEqual({ date: { start: "2026-12-06" } });
  });

  it("writes nothing about a choice the curator did not make", () => {
    const properties = row();
    expect(properties["Category"]).toBeUndefined();
    expect(properties["Tags"]).toBeUndefined();
  });

  it("ticks the no-text checkbox for a post without words and clears it when words exist", () => {
    const withColumn = { ...source, noText: "No text on X" };
    expect(row({ source: withColumn, text: "   " })["No text on X"]).toEqual({ checkbox: true });
    expect(row({ source: withColumn, text: "Words" })["No text on X"]).toEqual({
      checkbox: false,
    });
    expect(row()["No text on X"]).toBeUndefined();
  });

  it("clears the content column for a post without words instead of writing an empty text item", () => {
    expect(row({ text: "   " })["Content"]).toEqual({ rich_text: [] });
  });

  it("writes the picked category and tags", () => {
    const properties = row({ choices: { category: "Motion", tags: ["Bold"] } });
    expect(properties["Category"]).toEqual({ select: { name: "Motion" } });
    expect(properties["Tags"]).toEqual({ multi_select: [{ name: "Bold" }] });
  });

  it("drops a tag the column does not offer, and refuses an unknown category", () => {
    const properties = row({ choices: { category: "UI", tags: ["Minimal", "Gone"] } });
    expect(properties["Tags"]).toEqual({ multi_select: [{ name: "Minimal" }] });
    expect(() => row({ choices: { category: "Gone" } })).toThrow(/not a category/);
  });

  it("leaves out a text column the database does not have", () => {
    const properties = row({ source: { ...source, content: undefined } });
    expect(properties["Content"]).toBeUndefined();
  });
});

describe("existingPages", () => {
  const page = (id: string, link: string, date?: string): NotionPage => ({
    id,
    properties: {
      Link: { type: "url", url: link },
      ...(date ? { "Added date": { type: "date", date: { start: date } } } : {}),
    },
  });

  it("finds every row of the same post, whatever spelling the link has", () => {
    const pages = [
      page("p1", "https://x.com/other/status/111"),
      page("p2", "https://twitter.com/studio/status/222?s=20", "2026-01-02"),
      page("p3", "https://x.com/studio/status/222"),
    ];
    expect(existingPages(pages, "222")).toEqual([
      { pageId: "p2", date: "2026-01-02" },
      { pageId: "p3", date: null },
    ]);
  });

  it("answers none when the post is not in the data source, and skips pages without an id", () => {
    expect(existingPages([page("p1", "https://x.com/studio/status/111")], "999")).toEqual([]);
    expect(
      existingPages(
        [{ properties: { Link: { type: "url", url: "https://x.com/s/status/1" } } }],
        "1",
      ),
    ).toEqual([]);
  });

  it("keeps a row with no date date-less, so the refresh can stamp today", () => {
    expect(existingPages([page("p1", "https://x.com/studio/status/111")], "111")).toEqual([
      { pageId: "p1", date: null },
    ]);
  });
});

/* The 400 that sent a post back: the parent named the data source and the database at once, so
 * Notion validated the database branch and refused the data source type. */
describe("pageParent", () => {
  it("names the data source and nothing else", () => {
    expect(pageParent("2f26ee68-df30-4251-aad4-8ddc420cba3d")).toEqual({
      type: "data_source_id",
      data_source_id: "2f26ee68-df30-4251-aad4-8ddc420cba3d",
    });
  });
});

describe("previewContent", () => {
  it("returns the record for a full carousel of hosted pictures", () => {
    const content = previewContent(card([hosted(1), hosted(2), hosted(3), hosted(4)]));
    expect(content.length).toBeLessThanOrEqual(PREVIEW_CHAR_LIMIT);
    expect(parsePreview(content)?.items).toHaveLength(4);
  });

  it("accepts a record of exactly the limit", () => {
    const empty = card([photo("a.jpg")], "");
    const room = PREVIEW_CHAR_LIMIT - serializePreview(empty).length;
    const content = previewContent(card([photo("a.jpg")], "a".repeat(room)));
    expect(content.length).toBe(PREVIEW_CHAR_LIMIT);
  });

  it("saves without the avatar rather than refusing a post that only just does not fit", () => {
    const crowded: Preview = {
      ...card([photo("a".repeat(1700))]),
      avatar: `https://pbs.twimg.com/${"x".repeat(300)}.jpg`,
    };
    expect(serializePreview(crowded).length).toBeGreaterThan(PREVIEW_CHAR_LIMIT);
    expect(serializePreview({ ...crowded, avatar: null }).length).toBeLessThanOrEqual(
      PREVIEW_CHAR_LIMIT,
    );

    const content = previewContent(crowded);
    expect(content.length).toBeLessThanOrEqual(PREVIEW_CHAR_LIMIT);
    // Still a whole record, just one without a face.
    const parsed = parsePreview(content);
    expect(parsed?.avatar).toBeNull();
    expect(parsed?.items).toHaveLength(1);
  });

  it("saves without the small copies before refusing a post that only just does not fit", () => {
    const crowded: Preview = card([
      { ...photo("a".repeat(1500)), small: `https://cdn.jsdelivr.net/${"b".repeat(300)}.webp` },
    ]);
    expect(serializePreview(crowded).length).toBeGreaterThan(PREVIEW_CHAR_LIMIT);

    const content = previewContent(crowded);
    expect(content.length).toBeLessThanOrEqual(PREVIEW_CHAR_LIMIT);
    const parsed = parsePreview(content);
    expect(parsed?.items).toHaveLength(1);
    expect(parsed?.items[0]?.src).toBe("a".repeat(1500));
    expect(parsed?.items[0]?.small).toBeUndefined();
  });

  it("drops small copies and the avatar together when either alone leaves the record too long", () => {
    const crowded: Preview = {
      ...card([
        { ...photo("a".repeat(1650)), small: `https://cdn.jsdelivr.net/${"b".repeat(120)}.webp` },
      ]),
      avatar: `https://pbs.twimg.com/${"x".repeat(200)}.jpg`,
    };
    const withoutAvatar = serializePreview({ ...crowded, avatar: null });
    expect(withoutAvatar.length).toBeGreaterThan(PREVIEW_CHAR_LIMIT);
    const withoutSmall = serializePreview({
      ...crowded,
      items: crowded.items.map((item) => {
        const { small: _small, ...rest } = item;
        return rest;
      }),
    });
    expect(withoutSmall.length).toBeGreaterThan(PREVIEW_CHAR_LIMIT);
    expect(
      serializePreview({ ...crowded, avatar: null, items: [{ ...photo("a".repeat(1650)) }] })
        .length,
    ).toBeLessThanOrEqual(PREVIEW_CHAR_LIMIT);

    const parsed = parsePreview(previewContent(crowded));
    expect(parsed?.avatar).toBeNull();
    expect(parsed?.items[0]?.small).toBeUndefined();
    expect(parsed?.items[0]?.src).toBe("a".repeat(1650));
  });

  it("refuses a longer record with its length, instead of cutting it into nonsense", () => {
    const tooLong = card([photo("a".repeat(2000)), photo("b.jpg")]);
    const withoutAvatar = serializePreview({ ...tooLong, avatar: null }).length;
    expect(withoutAvatar).toBeGreaterThan(PREVIEW_CHAR_LIMIT);
    expect(() => previewContent(tooLong)).toThrow(
      new RegExp(
        `record is ${serializePreview(tooLong).length} characters \\(${withoutAvatar} without the avatar\\); Notion keeps ${PREVIEW_CHAR_LIMIT}`,
      ),
    );
  });
});

describe("fetchPost", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const stub = (status: number, body: unknown) => {
    const calls: { url: string; init?: RequestInit | undefined }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return {
          ok: status < 400,
          status,
          text: async () => JSON.stringify(body),
          json: async () => body,
        } as unknown as Response;
      }),
    );
    return calls;
  };

  it("names itself, since the endpoint answers 401 to a request without a User-Agent", async () => {
    const calls = stub(200, { tweet: { text: "A post" } });
    await expect(fetchPost("20")).resolves.toEqual({ text: "A post" });
    expect(calls[0]?.url).toBe("https://api.fxtwitter.com/status/20");
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers["user-agent"]).toMatch(/tweetfolio/);
  });

  it("reports the body of a refusal, so a 401 says why", async () => {
    stub(401, { message: "missing user agent" });
    await expect(fetchPost("20")).rejects.toThrow(/401: .*missing user agent/);
  });
});

describe("publish", () => {
  const SOURCE_ID = "2f26ee68-df30-4251-aad4-8ddc420cba3d";
  const schema = {
    id: SOURCE_ID,
    properties: {
      Name: { type: "title" },
      Link: { type: "url" },
      Preview: { type: "rich_text" },
      Content: { type: "rich_text" },
      Category: { type: "select", select: { options: [{ name: "UI" }] } },
      Tags: { type: "multi_select", multi_select: { options: [{ name: "Minimal" }] } },
      "Added date": { type: "date" },
    },
  };
  const page = (id: string, link: string, date?: string) => ({
    id,
    properties: {
      Link: { type: "url", url: link },
      ...(date ? { "Added date": { type: "date", date: { start: date } } } : {}),
    },
  });
  const tweet = {
    text: "A quiet onboarding flow",
    created_timestamp: 1_714_729_200,
    author: {
      name: "Studio",
      screen_name: "studio",
      avatar_url: "https://pbs.twimg.com/avatar.jpg",
    },
    media: {
      photos: [{ url: "https://pbs.twimg.com/media/a.jpg?name=orig", width: 1600, height: 1200 }],
    },
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    forgetDataSource();
  });

  const env = () => {
    vi.stubEnv("NOTION_API_KEY", "test-notion");
    vi.stubEnv("NOTION_DATA_SOURCE_ID", SOURCE_ID);
    vi.stubEnv("GITHUB_TOKEN", "test-github");
    forgetDataSource();
  };

  function stubPublish(options: {
    pages: unknown[];
    tree?: string[];
    schema?: unknown;
    tweet?: unknown;
  }) {
    const calls: { method: string; url: string; body: Record<string, unknown> | null }[] = [];
    const json = (value: unknown) =>
      new Response(JSON.stringify(value), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body =
          typeof init?.body === "string"
            ? (JSON.parse(init.body) as Record<string, unknown>)
            : null;
        calls.push({ method, url, body });
        if (url === `https://api.notion.com/v1/data_sources/${SOURCE_ID}`)
          return json(options.schema ?? schema);
        if (url === `https://api.notion.com/v1/data_sources/${SOURCE_ID}/query`) {
          return json({ results: options.pages, has_more: false });
        }
        if (url === "https://api.notion.com/v1/pages") return json({ id: "new-page" });
        if (url.startsWith("https://api.notion.com/v1/pages/")) {
          return json({ id: url.split("/").at(-1) });
        }
        if (url.startsWith("https://api.fxtwitter.com/status/"))
          return json({ tweet: options.tweet ?? tweet });
        if (url.startsWith("https://pbs.twimg.com/")) {
          const width = (init as { cf?: { image?: { width?: number } } } | undefined)?.cf?.image
            ?.width;
          if (width) {
            return new Response(new Uint8Array(width).buffer as ArrayBuffer, {
              headers: { "content-type": "image/webp" },
            });
          }
          return new Response(new Uint8Array(4).buffer as ArrayBuffer, {
            headers: { "content-type": "image/jpeg" },
          });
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

  it("refreshes an existing row in place, trashes duplicates and removes replaced files", async () => {
    env();
    const oldPath = "media/studio/777/photo-deadbeef.webp";
    const calls = stubPublish({
      pages: [
        page("page-old", "https://twitter.com/studio/status/777?s=20", "2026-01-02"),
        page("page-dup", "https://x.com/studio/status/777", "2026-01-03"),
      ],
      tree: [oldPath],
    });

    const result = await publish("https://x.com/studio/status/777", {
      category: "UI",
      tags: ["Minimal"],
    });

    expect(result).toMatchObject({
      updated: true,
      pageId: "page-old",
      duplicatesRemoved: 1,
      replaced: 1,
      commits: 1,
    });
    expect(result.files.every((path) => path.startsWith("media/studio/777/"))).toBe(true);
    expect(result.files.some((path) => path.includes("/photo-"))).toBe(true);
    expect(result.files.some((path) => path.includes("/small-"))).toBe(true);

    // No second row is created; the first is patched and the duplicate is trashed.
    expect(
      calls.some(
        (call) => call.method === "POST" && call.url === "https://api.notion.com/v1/pages",
      ),
    ).toBe(false);
    const patch = calls.find(
      (call) => call.method === "PATCH" && call.url.endsWith("/pages/page-old"),
    );
    const properties = patch?.body?.["properties"] as Record<string, unknown>;
    expect(properties["Added date"]).toBeUndefined();
    expect(properties["Category"]).toEqual({ select: { name: "UI" } });
    const preview = JSON.stringify(properties["Preview"]);
    expect(preview).toContain("photo-");
    expect(preview).toContain("small-");

    const duplicate = calls.find(
      (call) => call.method === "PATCH" && call.url.endsWith("/pages/page-dup"),
    );
    expect(duplicate?.body).toEqual({ archived: true });

    // The old file leaves the repository in a deletion commit (tree entry with sha null).
    const deletion = calls.find(
      (call) =>
        call.method === "POST" &&
        call.url.endsWith("/git/trees") &&
        JSON.stringify(call.body).includes(oldPath),
    );
    expect(JSON.stringify(deletion?.body)).toContain('"sha":null');
  });

  it("creates one new row when the post is not in the data source yet", async () => {
    env();
    const calls = stubPublish({
      pages: [page("other", "https://x.com/other/status/111")],
    });

    const result = await publish("https://x.com/studio/status/888", {
      category: "UI",
      tags: ["Minimal"],
    });

    expect(result).toMatchObject({
      updated: false,
      pageId: "new-page",
      duplicatesRemoved: 0,
      replaced: 0,
      commits: 1,
    });
    expect(calls.some((call) => call.method === "PATCH" && call.url.includes("/pages/"))).toBe(
      false,
    );
    const created = calls.find(
      (call) => call.method === "POST" && call.url === "https://api.notion.com/v1/pages",
    );
    const properties = created?.body?.["properties"] as Record<string, unknown>;
    expect(properties["Added date"]).toEqual({ date: { start: expect.any(String) } });
    expect(properties["Category"]).toEqual({ select: { name: "UI" } });
    expect(properties["Tags"]).toEqual({ multi_select: [{ name: "Minimal" }] });
  });

  it("adds a Content column when the data source has none, so the words are kept", async () => {
    env();
    const { Content: _content, ...withoutContent } = schema.properties;
    const calls = stubPublish({
      pages: [],
      schema: { ...schema, properties: withoutContent },
    });

    await publish("https://x.com/studio/status/888");

    const schemaPatch = calls.find(
      (call) =>
        call.method === "PATCH" &&
        call.url === `https://api.notion.com/v1/data_sources/${SOURCE_ID}`,
    );
    expect(schemaPatch?.body).toEqual({ properties: { Content: { rich_text: {} } } });
    const created = calls.find(
      (call) => call.method === "POST" && call.url === "https://api.notion.com/v1/pages",
    );
    const properties = created?.body?.["properties"] as Record<string, unknown>;
    expect(properties["Content"]).toEqual({
      rich_text: [{ type: "text", text: { content: "A quiet onboarding flow" } }],
    });
  });

  it("ticks a picture-only post as having no text, adding the checkbox column when missing", async () => {
    env();
    const { Content: _content, ...withoutContent } = schema.properties;
    const calls = stubPublish({
      pages: [],
      schema: { ...schema, properties: withoutContent },
      tweet: { ...tweet, text: "" },
    });

    await publish("https://x.com/studio/status/888");

    const schemaPatch = calls.find(
      (call) =>
        call.method === "PATCH" &&
        call.url === `https://api.notion.com/v1/data_sources/${SOURCE_ID}`,
    );
    expect(schemaPatch?.body).toEqual({ properties: { "No text on X": { checkbox: {} } } });
    const created = calls.find(
      (call) => call.method === "POST" && call.url === "https://api.notion.com/v1/pages",
    );
    const properties = created?.body?.["properties"] as Record<string, unknown>;
    expect(properties["No text on X"]).toEqual({ checkbox: true });
    expect(properties["Content"]).toBeUndefined();
  });

  it("ticks the no-text checkbox and clears Content when a refreshed post has no words", async () => {
    env();
    const calls = stubPublish({
      pages: [page("page-old", "https://x.com/studio/status/777", "2026-01-02")],
      schema: {
        ...schema,
        properties: { ...schema.properties, "No text on X": { type: "checkbox" } },
      },
      tweet: { ...tweet, text: "   " },
    });

    await publish("https://x.com/studio/status/777");

    const patch = calls.find(
      (call) => call.method === "PATCH" && call.url.endsWith("/pages/page-old"),
    );
    const properties = patch?.body?.["properties"] as Record<string, unknown>;
    expect(properties["Content"]).toEqual({ rich_text: [] });
    expect(properties["No text on X"]).toEqual({ checkbox: true });
  });

  it("clears the no-text tick when a refreshed post has words", async () => {
    env();
    const calls = stubPublish({
      pages: [page("page-old", "https://x.com/studio/status/777", "2026-01-02")],
      schema: {
        ...schema,
        properties: { ...schema.properties, "No text on X": { type: "checkbox" } },
      },
    });

    await publish("https://x.com/studio/status/777");

    const patch = calls.find(
      (call) => call.method === "PATCH" && call.url.endsWith("/pages/page-old"),
    );
    const properties = patch?.body?.["properties"] as Record<string, unknown>;
    expect(properties["No text on X"]).toEqual({ checkbox: false });
    expect(properties["Content"]).toEqual({
      rich_text: [{ type: "text", text: { content: "A quiet onboarding flow" } }],
    });
  });
});

describe("ensureContentProperty", () => {
  const SOURCE_ID = "2f26ee68-df30-4251-aad4-8ddc420cba3d";
  const source: DataSource = {
    id: SOURCE_ID,
    title: "Name",
    link: "Link",
    preview: "Preview",
    options: { categories: [], tags: [] },
  };
  const json = (value: unknown) =>
    new Response(JSON.stringify(value), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("keeps an existing content column, whatever its name", async () => {
    vi.stubEnv("NOTION_API_KEY", "test-notion");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(ensureContentProperty({ ...source, content: "Text" })).resolves.toBe("Text");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("adds a Content rich-text column when the data source has none", async () => {
    vi.stubEnv("NOTION_API_KEY", "test-notion");
    const calls: { method: string; url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        calls.push({
          method: init?.method ?? "GET",
          url: String(input),
          body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
        });
        return json({ id: SOURCE_ID });
      }),
    );
    await expect(ensureContentProperty(source)).resolves.toBe("Content");
    expect(calls).toEqual([
      {
        method: "PATCH",
        url: `https://api.notion.com/v1/data_sources/${SOURCE_ID}`,
        body: { properties: { Content: { rich_text: {} } } },
      },
    ]);
  });

  it("says how to fix it when Notion refuses to add the column", async () => {
    vi.stubEnv("NOTION_API_KEY", "test-notion");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("restricted", { status: 403 })),
    );
    await expect(ensureContentProperty(source)).rejects.toThrow(/Content column.*403.*Content/);
  });
});

describe("ensureNoTextProperty", () => {
  const SOURCE_ID = "2f26ee68-df30-4251-aad4-8ddc420cba3d";
  const source: DataSource = {
    id: SOURCE_ID,
    title: "Name",
    link: "Link",
    preview: "Preview",
    options: { categories: [], tags: [] },
  };
  const json = (value: unknown) =>
    new Response(JSON.stringify(value), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("keeps an existing no-text checkbox column, whatever its name", async () => {
    vi.stubEnv("NOTION_API_KEY", "test-notion");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(ensureNoTextProperty({ ...source, noText: "No text" })).resolves.toBe("No text");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("adds a No text on X checkbox column when the data source has none", async () => {
    vi.stubEnv("NOTION_API_KEY", "test-notion");
    const calls: { method: string; url: string; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        calls.push({
          method: init?.method ?? "GET",
          url: String(input),
          body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
        });
        return json({ id: SOURCE_ID });
      }),
    );
    await expect(ensureNoTextProperty(source)).resolves.toBe("No text on X");
    expect(calls).toEqual([
      {
        method: "PATCH",
        url: `https://api.notion.com/v1/data_sources/${SOURCE_ID}`,
        body: { properties: { "No text on X": { checkbox: {} } } },
      },
    ]);
  });

  it("says how to fix it when Notion refuses to add the checkbox", async () => {
    vi.stubEnv("NOTION_API_KEY", "test-notion");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("restricted", { status: 403 })),
    );
    await expect(ensureNoTextProperty(source)).rejects.toThrow(
      /"No text on X" checkbox.*403.*"No text on X"/,
    );
  });
});
