import { createFileRoute } from "@tanstack/react-router";

import { MAX_QUERY_LENGTH } from "@/lib/filters";
import { SITE_AUTHOR, SITE_NAME, SITE_URL, socialMeta } from "@/lib/seo";
import {
  MAX_QUERY_BODY,
  SEARCH_DOC_DESCRIPTION,
  SEARCH_DOC_PATH,
  SEARCH_LIMIT,
  SEARCH_PATH,
} from "@/lib/site-search";

/* The manual states the limits the server enforces, read from the same constants, so a changed
 * allowance cannot leave the page promising an old one. */
const BODY_LIMIT_KIB = MAX_QUERY_BODY / 1024;

/* The page's own copy of the site's link style: a document, not a card, so there is no parent to
 * hover and the .link-ink rule does not apply. */
const LINK =
  "text-foreground underline decoration-foreground decoration-dotted decoration-[1.5px] underline-offset-[3px] transition-colors hover:text-[color:var(--link-hover)] hover:decoration-current focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden";

/** A field or a status, in the shape the fact sheet uses: name, then what it means. */
function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-y-0.5 border-b border-border/70 py-2.5 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)] sm:gap-x-5 sm:gap-y-0">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 text-foreground">{children}</dd>
    </div>
  );
}

function Code({ children }: { children: string }) {
  return (
    <pre className="mt-3 overflow-x-auto rounded-lg bg-card p-4 text-[13px] leading-relaxed text-foreground ring-1 ring-border">
      <code>{children}</code>
    </pre>
  );
}

export const Route = createFileRoute("/search-api")({
  head: () => ({
    meta: [
      { title: `Search API — ${SITE_NAME}` },
      { name: "description", content: SEARCH_DOC_DESCRIPTION },
      { property: "og:title", content: `Search API — ${SITE_NAME}` },
      { property: "og:description", content: SEARCH_DOC_DESCRIPTION },
      { property: "og:type", content: "article" },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:url", content: `${SITE_URL}${SEARCH_DOC_PATH}` },
      ...socialMeta(),
      { name: "author", content: SITE_AUTHOR },
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}${SEARCH_DOC_PATH}` }],
  }),
  component: SearchApiPage,
});

/**
 * The endpoint's manual: what it answers, the two ways to ask, and every status a caller can meet.
 * It says only what the server does — each line is checkable against the endpoint itself — so an
 * agent can read it instead of probing for the contract.
 */
export function SearchApiPage() {
  return (
    <div className="min-h-screen bg-background text-[15px] text-muted-foreground">
      <div className="mx-auto w-full max-w-[720px] px-4 py-12 sm:py-16">
        <p data-markdown="skip">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2.5 py-1 text-xs font-bold text-foreground transition hover:bg-foreground/12 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            ← Back to the archive
          </a>
        </p>

        <h1 className="mt-8 text-2xl leading-tight font-medium text-foreground">Search API</h1>
        <p className="mt-1 text-sm">The one machine interface of {SITE_NAME}</p>

        <div className="mt-6 space-y-4 text-[17px] leading-relaxed">
          <p>
            The endpoint answers one question: which posts in the archive, and which pages of this
            site, match these words. Keyword only, on the ranking the wall itself uses, so the
            answer and the page do not disagree. It returns Markdown — one line per post, with the
            matched words, the author, the date, the category and the tags.
          </p>
          <p>
            Results link to the post's card in the archive, and the card links to the original post
            on X. There is no index to crawl and no account: one request replaces the walk.
          </p>
        </div>

        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">Ask with GET</h2>
          <Code>{`GET ${SITE_URL}${SEARCH_PATH}?q=motion%20design`}</Code>
          <p className="mt-3 leading-relaxed">
            The words go in <span className="text-foreground">q</span>. Spaces and punctuation are
            fine; the query is capped at {MAX_QUERY_LENGTH} characters, which is more than a ranking
            needs.
          </p>
        </section>

        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">Ask with QUERY</h2>
          <p className="mt-4 leading-relaxed">
            The same endpoint takes the words in the body, for a caller that would rather not build
            them into an address. Plain text is the whole query; JSON is the same text in a{" "}
            <span className="text-foreground">q</span> field.
          </p>
          <Code>{`QUERY ${SITE_URL}${SEARCH_PATH}
Content-Type: text/plain

motion design`}</Code>
          <Code>{`QUERY ${SITE_URL}${SEARCH_PATH}
Content-Type: application/json

{"q": "motion design"}`}</Code>
          <p className="mt-3 leading-relaxed">
            A JSON body without a <span className="text-foreground">q</span> string is no query, and
            is answered with the same <span className="text-foreground">400</span> an empty GET
            gets. A body over {BODY_LIMIT_KIB} KiB is refused unread.
          </p>
        </section>

        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">What comes back</h2>
          <Code>{`# Search results for: "motion"

Three posts and no pages match.

Each post links to its card in the archive, and the card links to the original status on X.

## Posts

- [Motion studies in onboarding](https://tweetfolio.fyi/?q=motion#post-1) — @figmadesign · 3 Mar 2026 · Product · Minimal, UI · [original](https://x.com/figma/status/1)

_The archive was last read 8 Dec 2026, 17:50 UTC._`}</Code>
          <p className="mt-3 leading-relaxed">
            The last line is the age of the answer: the time the archive copy was read, which is
            older than the visit whenever the site is serving a saved copy.
          </p>
        </section>

        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">Statuses</h2>
          <dl className="mt-4 border-t border-border/70">
            <Row term="200">
              An answer, whether or not anything matched. A query nobody matches says so and points
              at the archive and the site facts.
            </Row>
            <Row term="304">
              You sent <span className="text-foreground">If-None-Match</span> with the answer's tag
              and nothing changed, so the body is empty and yours is still current.
            </Row>
            <Row term="400">
              No query. The body names the form to use; nothing was searched and nothing was read.
            </Row>
            <Row term="413">
              The body was larger than {BODY_LIMIT_KIB} KiB. Send the words, not a document.
            </Row>
            <Row term="429">
              More than {SEARCH_LIMIT} searches from one address in a minute.{" "}
              <span className="text-foreground">Retry-After</span> says how long.
            </Row>
            <Row term="500">
              The site failed while answering. A search gets Markdown back, not the HTML error page.
            </Row>
          </dl>
        </section>

        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">Headers</h2>
          <dl className="mt-4 border-t border-border/70">
            <Row term="content-type">
              <span className="text-foreground">text/markdown; charset=utf-8</span> — the answer is
              never HTML.
            </Row>
            <Row term="accept-query">
              <span className="text-foreground">?q=&#123;query&#125;</span> — the form to fill in.
            </Row>
            <Row term="x-markdown-tokens">
              The estimate the convention carries: four characters to a token.
            </Row>
            <Row term="etag">
              A weak tag for the answer. Send it back as{" "}
              <span className="text-foreground">If-None-Match</span> for a{" "}
              <span className="text-foreground">304</span>.
            </Row>
            <Row term="allow">
              <span className="text-foreground">GET, HEAD, QUERY, OPTIONS</span> — what the endpoint
              accepts.
            </Row>
            <Row term="access-control-allow-origin">
              <span className="text-foreground">*</span> — public and read-only, so a tool in a
              browser can call it. <span className="text-foreground">OPTIONS</span> answers the
              preflight and allows <span className="text-foreground">Content-Type</span>.
            </Row>
          </dl>
        </section>

        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">What it is not</h2>
          <ul className="mt-4 space-y-2.5">
            <li>
              <span className="text-foreground">Not a web search.</span> It searches this archive
              and this site's pages, nothing else.
            </li>
            <li>
              <span className="text-foreground">Not a feed and not a full archive dump.</span> An
              empty query is a mistake, not a request for everything; the archive at{" "}
              <a href="/" className={LINK}>
                /
              </a>{" "}
              is the whole wall, as HTML or as Markdown.
            </li>
            <li>
              <span className="text-foreground">Not an account, and not writable.</span> There is no
              key, no session and no <span className="text-foreground">POST</span>.
            </li>
          </ul>
        </section>

        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">Where the rest is written down</h2>
          <p className="mt-4 leading-relaxed">
            The{" "}
            <a href="/grounding" className={LINK}>
              site facts
            </a>{" "}
            say who publishes this archive and what it is not;{" "}
            <a href="/llms.txt" className={LINK}>
              llms.txt
            </a>{" "}
            maps the site in one file;{" "}
            <a href="/.well-known/agent-skills/tweetfolio/SKILL.md" className={LINK}>
              the skill file
            </a>{" "}
            says how an agent should read it. This page is the manual for the endpoint they all
            point at.
          </p>
        </section>

        <footer className="mt-14 border-t border-border/70 pt-5 text-sm" data-markdown="skip">
          <p>
            <span className="text-foreground">{SITE_NAME}</span> · search API ·{" "}
            <a href="/" className={LINK}>
              back to the archive
            </a>
          </p>
        </footer>
      </div>
    </div>
  );
}
