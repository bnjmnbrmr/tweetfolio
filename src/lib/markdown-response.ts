import { conditional, weakEtag } from "./http-cache";
import { htmlToMarkdown } from "./html-to-markdown";
import { agentFrontMatter } from "./site-search";

/**
 * The page as Markdown, for the reader that asked for it. A page that is missing or broken is
 * converted too, with its own status: an agent that followed a dead link or hit a failed render
 * should read the same 404 or 500 a browser sees instead of falling back to parsing HTML. `Vary` keeps a cache from handing the
 * markdown to a browser, and the token count is the estimate the convention carries — four
 * characters to a token — so an agent can budget before it reads.
 *
 * Front-matter first: an agent that read a page as markdown was told what the search endpoint is
 * in an HTML head it never receives, so the same four entries travel with the text.
 *
 * The tag travels with the text for the same reason the tokens do: a second read of an unchanged
 * page costs one request instead of one response.
 */
export async function asMarkdown(response: Response, request?: Request): Promise<Response> {
  if (response.status !== 200 && response.status !== 404 && response.status !== 500)
    return response;
  if (!(response.headers.get("content-type") ?? "").includes("text/html")) return response;
  const markdown = `${agentFrontMatter()}${htmlToMarkdown(await response.text())}`;
  const headers = new Headers(response.headers);
  headers.set("content-type", "text/markdown; charset=utf-8");
  headers.delete("content-length");
  headers.set("x-markdown-tokens", String(Math.ceil(markdown.length / 4)));
  headers.set("etag", weakEtag(markdown));
  headers.set("vary", withAccept(headers.get("vary")));
  const answer = new Response(markdown, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  return request ? conditional(answer, request) : answer;
}

/**
 * The HTML answer, saying that it was negotiated. Without this line only the Markdown answer
 * carries `Vary: Accept`, and a cache in front is free to hand HTML to the reader that asked for
 * text — or the other way round. Merged rather than replaced: a page may vary on more than this.
 */
export function withAcceptVary(response: Response): Response {
  const vary = response.headers.get("vary");
  const merged = withAccept(vary);
  if (merged === vary) return response;
  try {
    response.headers.set("vary", merged);
    return response;
  } catch {
    /* Some answers carry locked headers — a redirect or a response passed through from fetch —
     * and changing them in place throws. Copy the head and wrap the same body instead; without
     * this an OAuth redirect became a 500 error page before the browser ever left the site. */
    const headers = new Headers(response.headers);
    headers.set("vary", merged);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}

/**
 * The header with `Accept` in it, as a token rather than a prefix: `Accept-Encoding` is a different
 * thing and must not be mistaken for it.
 */
function withAccept(vary: string | null): string {
  const tokens = (vary ?? "")
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.some((token) => token.toLowerCase() === "accept")) return vary ?? "";
  return [...tokens, "Accept"].join(", ");
}
