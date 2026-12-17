import { describe, expect, it } from "vitest";

import { asMarkdown, withAcceptVary } from "@/lib/markdown-response";

const page = (status: number, heading: string, line: string) =>
  new Response(
    `<!doctype html><html><body><main><h1>${heading}</h1><p>${line}</p></main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );

const notFound = () => page(404, "404", "Page not found");
const failed = () => page(500, "Something went wrong", "Try again in a moment");
const home = () => page(200, "tweetfolio", "Posts from the people who build the web");

/** The answer without the front-matter every converted page now carries. */
function bodyOnly(text: string): string {
  const end = text.indexOf("---\n\n", 4);
  expect(end).toBeGreaterThan(0);
  return text.slice(end + "---\n\n".length);
}

describe("asMarkdown", () => {
  it("keeps the missing page's status", async () => {
    const answer = await asMarkdown(notFound());
    const text = await answer.text();

    expect(answer.status).toBe(404);
    expect(answer.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(answer.headers.get("vary")).toBe("Accept");
    expect(bodyOnly(text)).toBe("# 404\n\nPage not found\n");
  });

  it("keeps the failed page's status", async () => {
    const answer = await asMarkdown(failed());
    const text = await answer.text();

    expect(answer.status).toBe(500);
    expect(answer.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(bodyOnly(text)).toBe("# Something went wrong\n\nTry again in a moment\n");
  });

  it("still converts a page that answered", async () => {
    const answer = await asMarkdown(home());
    const text = await answer.text();

    expect(answer.status).toBe(200);
    expect(answer.headers.get("x-markdown-tokens")).toBe(String(Math.ceil(text.length / 4)));
    expect(bodyOnly(text)).toBe("# tweetfolio\n\nPosts from the people who build the web\n");
  });

  it("gives the same bytes a tag, and answers 304 to a reader that has them", async () => {
    const request = (headers: Record<string, string>) =>
      new Request("https://tweetfolio.test/", { headers });
    const first = await asMarkdown(home(), request({ accept: "text/markdown" }));
    const etag = first.headers.get("etag");

    expect(etag).toMatch(/^W\/"/);
    const again = await asMarkdown(
      home(),
      request({ accept: "text/markdown", "if-none-match": etag! }),
    );
    expect(again.status).toBe(304);
    expect(again.headers.get("etag")).toBe(etag);
    expect(await again.text()).toBe("");
  });

  it("says the HTML answer was negotiated as well", () => {
    expect(withAcceptVary(home()).headers.get("vary")).toBe("Accept");
    const encoding = new Response("x", { headers: { vary: "Accept-Encoding" } });
    expect(withAcceptVary(encoding).headers.get("vary")).toBe("Accept-Encoding, Accept");
  });

  it("adds Vary to a redirect whose headers are locked instead of throwing", () => {
    const redirect = Response.redirect("https://tweetfolio.fyi/admin", 302);
    const answer = withAcceptVary(redirect);

    expect(answer.status).toBe(302);
    expect(answer.headers.get("location")).toBe("https://tweetfolio.fyi/admin");
    expect(answer.headers.get("vary")).toBe("Accept");
  });

  it("tells the agent where the search is, before the page's own text", async () => {
    const text = await (await asMarkdown(home())).text();

    expect(text.startsWith("---\nagent:\n")).toBe(true);
    expect(text).toContain('  endpoint: "https://tweetfolio.fyi/.well-known/search?q={query}"');
    expect(text).toContain('  method: "GET"');
    expect(text.indexOf("agent:")).toBeLessThan(text.indexOf("# tweetfolio"));
  });
});
