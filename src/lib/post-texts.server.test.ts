import { afterEach, describe, expect, it, vi } from "vitest";

import { forgetDataSource } from "@/lib/notion-source.server";
import { fillPostText, scanPostTexts } from "@/lib/post-texts.server";
import { POST_TEXT_LIMIT } from "@/lib/publish.server";

const SOURCE_ID = "2f26ee68-df30-4251-aad4-8ddc420cba3d";
const schema = {
  id: SOURCE_ID,
  properties: {
    Name: { type: "title" },
    Link: { type: "url" },
    Preview: { type: "rich_text" },
  },
};
const link = "https://x.com/studio/status/777";

const title = (text: string) => ({ type: "title", title: [{ plain_text: text }] });
const rich = (text: string) => ({ type: "rich_text", rich_text: [{ plain_text: text }] });

const pageFor = (id: string, url: string, extra: Record<string, unknown> = {}) => ({
  id,
  properties: {
    Name: title("@studio"),
    ...extra,
    Link: { type: "url", url },
  },
});

type Call = { method: string; url: string; body: Record<string, unknown> | null };

function stub(options: {
  schema?: unknown;
  pages?: unknown[];
  page?: unknown;
  tweet?: unknown;
  schemaPatchStatus?: number;
}) {
  const calls: Call[] = [];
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
        typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      calls.push({ method, url, body });
      if (url === `https://api.notion.com/v1/data_sources/${SOURCE_ID}`) {
        if (method === "PATCH" && options.schemaPatchStatus) {
          return new Response("restricted", { status: options.schemaPatchStatus });
        }
        return json(options.schema ?? schema);
      }
      if (url === `https://api.notion.com/v1/data_sources/${SOURCE_ID}/query`) {
        return json({ results: options.pages ?? [], has_more: false });
      }
      if (url.startsWith("https://api.notion.com/v1/pages/")) {
        if (method === "PATCH") return json({ id: url.split("/").at(-1) });
        return json(options.page ?? {});
      }
      if (url.startsWith("https://api.fxtwitter.com/status/")) {
        return json({ tweet: options.tweet ?? { text: "A quiet onboarding flow" } });
      }
      throw new Error(`unexpected fetch ${method} ${url}`);
    }),
  );
  return calls;
}

function env() {
  vi.stubEnv("NOTION_API_KEY", "test-notion");
  vi.stubEnv("NOTION_DATA_SOURCE_ID", SOURCE_ID);
  forgetDataSource();
}

const notionPatches = (calls: Call[], path: string) =>
  calls.filter(
    (call) => call.method === "PATCH" && call.url === `https://api.notion.com/v1${path}`,
  );

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  forgetDataSource();
});

describe("scanPostTexts", () => {
  it("lists only rows without post text, never counting a handle-only title", async () => {
    env();
    stub({
      pages: [
        pageFor("page-1", link),
        pageFor("page-2", "https://x.com/studio/status/778", { Content: rich("Real words.") }),
        pageFor("page-3", "https://x.com/studio/status/779", {
          Name: title("A legacy title that is real words."),
        }),
      ],
    });

    await expect(scanPostTexts()).resolves.toEqual({
      posts: [{ id: "777", pageId: "page-1", link }],
      entries: 3,
      hasContent: false,
      noText: 0,
    });
  });

  it("says when the data source already has a content column", async () => {
    env();
    stub({
      schema: { ...schema, properties: { ...schema.properties, Content: { type: "rich_text" } } },
      pages: [pageFor("page-1", link)],
    });

    await expect(scanPostTexts()).resolves.toEqual({
      posts: [{ id: "777", pageId: "page-1", link }],
      entries: 1,
      hasContent: true,
      noText: 0,
    });
  });

  it("skips rows ticked as having no text on X and counts them separately", async () => {
    env();
    stub({
      schema: {
        ...schema,
        properties: { ...schema.properties, "No text on X": { type: "checkbox" } },
      },
      pages: [
        pageFor("page-1", link, { "No text on X": { type: "checkbox", checkbox: true } }),
        pageFor("page-2", "https://x.com/studio/status/778"),
      ],
    });

    await expect(scanPostTexts()).resolves.toEqual({
      posts: [{ id: "778", pageId: "page-2", link: "https://x.com/studio/status/778" }],
      entries: 2,
      hasContent: false,
      noText: 1,
    });
  });
});

describe("a post with no text on X", () => {
  it("is listed once, marked, and skipped by the next scan", async () => {
    env();
    const schemaProps: Record<string, { type?: string }> = { ...schema.properties };
    const rowProps: Record<string, Record<string, unknown>> = {
      Name: title("@studio"),
      Link: { type: "url", url: link },
    };
    const calls: Call[] = [];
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
        if (url === `https://api.notion.com/v1/data_sources/${SOURCE_ID}`) {
          if (method === "PATCH") {
            const added = (body?.["properties"] ?? {}) as Record<string, Record<string, unknown>>;
            for (const [name, definition] of Object.entries(added)) {
              schemaProps[name] = { type: "checkbox" in definition ? "checkbox" : "rich_text" };
            }
            return json({});
          }
          return json({ id: SOURCE_ID, properties: schemaProps });
        }
        if (url === `https://api.notion.com/v1/data_sources/${SOURCE_ID}/query`) {
          return json({ results: [{ id: "page-1", properties: rowProps }], has_more: false });
        }
        if (url === "https://api.notion.com/v1/pages/page-1") {
          if (method === "PATCH") {
            const changed = (body?.["properties"] ?? {}) as Record<string, Record<string, unknown>>;
            for (const [name, value] of Object.entries(changed)) {
              rowProps[name] = { type: "checkbox" in value ? "checkbox" : "rich_text", ...value };
            }
            return json({ id: "page-1" });
          }
          return json({ id: "page-1", properties: rowProps });
        }
        if (url === "https://api.fxtwitter.com/status/777") return json({ tweet: { text: "" } });
        throw new Error(`unexpected fetch ${method} ${url}`);
      }),
    );

    await expect(scanPostTexts()).resolves.toEqual({
      posts: [{ id: "777", pageId: "page-1", link }],
      entries: 1,
      hasContent: false,
      noText: 0,
    });
    await expect(fillPostText({ id: "777", pageId: "page-1" })).resolves.toEqual({
      id: "777",
      link,
      updated: false,
      noText: true,
    });
    await expect(scanPostTexts()).resolves.toEqual({
      posts: [],
      entries: 1,
      hasContent: false,
      noText: 1,
    });
    expect(calls.filter((call) => call.url.startsWith("https://api.fxtwitter.com/"))).toHaveLength(
      1,
    );
  });
});

describe("fillPostText", () => {
  it("adds a Content column when missing, then writes the post's real text into the row", async () => {
    env();
    const calls = stub({ page: pageFor("page-1", link) });

    await expect(fillPostText({ id: "777", pageId: "page-1" })).resolves.toEqual({
      id: "777",
      link,
      updated: true,
    });

    const schemaPatch = notionPatches(calls, `/data_sources/${SOURCE_ID}`)[0];
    expect(schemaPatch?.body).toEqual({ properties: { Content: { rich_text: {} } } });

    const pagePatch = notionPatches(calls, "/pages/page-1")[0];
    expect(pagePatch?.body).toEqual({
      properties: {
        Content: { rich_text: [{ type: "text", text: { content: "A quiet onboarding flow" } }] },
      },
    });
    const tweet = calls.find((call) => call.url.startsWith("https://api.fxtwitter.com/"));
    expect(tweet?.url).toBe("https://api.fxtwitter.com/status/777");
  });

  it("uses an existing content column and stores trimmed text up to the limit", async () => {
    env();
    const long = `  ${"a".repeat(POST_TEXT_LIMIT + 50)}  `;
    const calls = stub({
      schema: {
        ...schema,
        properties: { ...schema.properties, Text: { type: "rich_text" } },
      },
      page: pageFor("page-1", link),
      tweet: { text: long },
    });

    await expect(fillPostText({ id: "777", pageId: "page-1" })).resolves.toMatchObject({
      updated: true,
    });

    expect(notionPatches(calls, `/data_sources/${SOURCE_ID}`)).toHaveLength(0);
    const pagePatch = notionPatches(calls, "/pages/page-1")[0];
    const properties = pagePatch?.body?.["properties"] as
      Record<string, { rich_text: { text: { content: string } }[] }> | undefined;
    expect(properties?.["Text"]?.rich_text[0]?.text.content).toBe("a".repeat(POST_TEXT_LIMIT));
  });

  it("leaves a row that already has text alone", async () => {
    env();
    const calls = stub({ page: pageFor("page-1", link, { Content: rich("Already here.") }) });

    await expect(fillPostText({ id: "777", pageId: "page-1" })).resolves.toEqual({
      id: "777",
      link,
      updated: false,
    });
    expect(calls.some((call) => call.url.startsWith("https://api.fxtwitter.com/"))).toBe(false);
    expect(notionPatches(calls, "/pages/page-1")).toHaveLength(0);
  });

  it("refuses a row that belongs to a different post", async () => {
    env();
    const calls = stub({ page: pageFor("page-1", "https://x.com/studio/status/888") });
    await expect(fillPostText({ id: "777", pageId: "page-1" })).rejects.toThrow(/different post/);
    expect(notionPatches(calls, "/pages/page-1")).toHaveLength(0);
  });

  it("marks a post with no text on X as done, adding the checkbox column when missing", async () => {
    env();
    const calls = stub({ page: pageFor("page-1", link), tweet: { text: "   " } });
    await expect(fillPostText({ id: "777", pageId: "page-1" })).resolves.toEqual({
      id: "777",
      link,
      updated: false,
      noText: true,
    });
    expect(notionPatches(calls, `/data_sources/${SOURCE_ID}`)[0]?.body).toEqual({
      properties: { "No text on X": { checkbox: {} } },
    });
    expect(notionPatches(calls, "/pages/page-1")[0]?.body).toEqual({
      properties: { "No text on X": { checkbox: true } },
    });
  });

  it("reuses an existing no-text checkbox column and marks the row there", async () => {
    env();
    const calls = stub({
      schema: { ...schema, properties: { ...schema.properties, "No text": { type: "checkbox" } } },
      page: pageFor("page-1", link),
      tweet: { text: "" },
    });
    await expect(fillPostText({ id: "777", pageId: "page-1" })).resolves.toMatchObject({
      updated: false,
      noText: true,
    });
    expect(notionPatches(calls, `/data_sources/${SOURCE_ID}`)).toHaveLength(0);
    expect(notionPatches(calls, "/pages/page-1")[0]?.body).toEqual({
      properties: { "No text": { checkbox: true } },
    });
  });

  it("skips X and Notion for a row already ticked as having no text", async () => {
    env();
    const calls = stub({
      schema: {
        ...schema,
        properties: { ...schema.properties, "No text on X": { type: "checkbox" } },
      },
      page: pageFor("page-1", link, { "No text on X": { type: "checkbox", checkbox: true } }),
    });
    await expect(fillPostText({ id: "777", pageId: "page-1" })).resolves.toEqual({
      id: "777",
      link,
      updated: false,
      noText: true,
    });
    expect(calls.some((call) => call.url.startsWith("https://api.fxtwitter.com/"))).toBe(false);
    expect(calls.some((call) => call.method === "PATCH")).toBe(false);
  });

  it("says how to fix it when Notion refuses the no-text checkbox", async () => {
    env();
    const calls = stub({
      page: pageFor("page-1", link),
      tweet: { text: "" },
      schemaPatchStatus: 403,
    });
    await expect(fillPostText({ id: "777", pageId: "page-1" })).rejects.toThrow(
      /"No text on X" checkbox.*403.*"No text on X"/,
    );
    expect(notionPatches(calls, "/pages/page-1")).toHaveLength(0);
  });

  it("stops before writing when Notion refuses the Content column", async () => {
    env();
    const calls = stub({ page: pageFor("page-1", link), schemaPatchStatus: 403 });
    await expect(fillPostText({ id: "777", pageId: "page-1" })).rejects.toThrow(
      /Could not add a Content column/,
    );
    expect(notionPatches(calls, "/pages/page-1")).toHaveLength(0);
  });
});
