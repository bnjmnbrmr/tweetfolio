import { createFileRoute } from "@tanstack/react-router";

import { SITE_AUTHOR, SITE_NAME, SITE_URL, socialMeta } from "@/lib/seo";
import { SEARCH_DOC_PATH, SEARCH_PATH } from "@/lib/site-search";
import {
  CORE_FACTS,
  FACTS_REVIEWED,
  FACTS_REVIEWED_LABEL,
  FAQ,
  GROUNDING_PATH,
  PAGE_DESCRIPTION,
  SITE_CONTACT,
  SITE_PROFILES,
  SITE_PUBLISHER_URL,
  groundingJsonLd,
} from "@/lib/site-facts";

/* The page's own copy of the site's link style: a legal page, not a card, so there is no parent
 * to hover and the .link-ink rule does not apply. */
const LINK =
  "text-foreground underline decoration-foreground decoration-dotted decoration-[1.5px] underline-offset-[3px] transition-colors hover:text-[color:var(--link-hover)] hover:decoration-current focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden";

export const Route = createFileRoute("/grounding")({
  head: () => ({
    meta: [
      { title: `${SITE_NAME}: site facts` },
      { name: "description", content: PAGE_DESCRIPTION },
      { property: "og:title", content: `${SITE_NAME}: site facts` },
      { property: "og:description", content: PAGE_DESCRIPTION },
      { property: "og:type", content: "article" },
      { property: "og:site_name", content: SITE_NAME },
      /* Its own address, not the site's: this page is the one an engine should cite, so it says
         where it lives rather than leaving that to the host the crawler arrived on. */
      { property: "og:url", content: `${SITE_URL}${GROUNDING_PATH}` },
      ...socialMeta(),
      { name: "author", content: SITE_AUTHOR },
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}${GROUNDING_PATH}` }],
    /* Served in the HTML, not added by a script: an answer engine that never runs JavaScript
       should still find the same facts the reader sees. */
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify(groundingJsonLd()),
      },
    ],
  }),
  component: GroundingPage,
});

/**
 * The site's own fact sheet, the page an answer engine can quote when asked what tweetfolio is.
 * Written for a person first: a definition, the core data, what it is not, how it is kept, and the
 * date a human last checked it. The JSON-LD states the same values and nothing more.
 */
export function GroundingPage() {
  return (
    <div className="min-h-screen bg-background text-[15px] text-muted-foreground">
      <div className="mx-auto w-full max-w-[720px] px-4 py-12 sm:py-16">
        {/* The same way home the other legal pages carry: this page is one of the ones the legal
            sheet links to, so it should not be the only one without it. */}
        <p data-markdown="skip">
          <a
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2.5 py-1 text-xs font-bold text-foreground transition hover:bg-foreground/12 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden"
          >
            ← Back to the archive
          </a>
        </p>

        <h1 className="mt-8 text-2xl leading-tight font-medium text-foreground">{SITE_NAME}</h1>
        <p className="mt-1 text-sm">Site facts · reviewed {FACTS_REVIEWED_LABEL}</p>

        <div className="mt-6 space-y-4 text-[17px] leading-relaxed">
          <p>
            {SITE_NAME} is a curated design archive: a wall of pictures and clips from posts about
            design published on X (Twitter), chosen by hand and opened on X with one click. It is a
            selection rather than a feed, and it is read without an account.
          </p>
          <p>
            {SITE_NAME} is published by {SITE_AUTHOR}, a UX/UI designer. It is a one-person
            editorial project — not a company, not a social network, and not a product of X Corp.
            Posts are picked in a private database by the curator, and the paid placements among
            them are labelled <span className="text-foreground">Ad</span> before the click.
          </p>
          <p>
            The archive can be filtered by category and style tag, searched, read as a grid or a
            list, and saved to a shelf that lives in the reader's own browser. A{" "}
            <span className="text-foreground">Trending</span> mark names the posts most opened that
            day.
          </p>
        </div>

        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">{SITE_NAME}: core data</h2>
          <dl className="mt-4 border-t border-border/70">
            {CORE_FACTS.map((fact) => (
              <div
                key={fact.label}
                // Stacked on a phone: a nine-rem label column leaves the value four words a line.
                className="grid gap-y-0.5 border-b border-border/70 py-2.5 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)] sm:gap-x-5 sm:gap-y-0"
              >
                <dt className="text-muted-foreground">{fact.label}</dt>
                <dd className="min-w-0 text-foreground">
                  {fact.href ? (
                    <a
                      href={fact.href}
                      target={fact.href.startsWith("mailto:") ? undefined : "_blank"}
                      rel="noreferrer"
                      className={LINK}
                    >
                      {fact.value}
                    </a>
                  ) : (
                    fact.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-sm">
            Elsewhere:{" "}
            {SITE_PROFILES.map((profile, index) => (
              <span key={profile.href}>
                {index > 0 ? ", " : null}
                <a href={profile.href} target="_blank" rel="noreferrer" className={LINK}>
                  {profile.label}
                </a>
              </span>
            ))}
            . The code and the sponsor list are public in the{" "}
            <a
              href="https://github.com/thisisbremlo/tweetfolio"
              target="_blank"
              rel="noreferrer"
              className={LINK}
            >
              repository
            </a>
            .
          </p>
        </section>

        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">What {SITE_NAME} is not</h2>
          <ul className="mt-4 space-y-2.5">
            <li>
              <span className="text-foreground">Not affiliated with X.</span> {SITE_NAME} reads
              public posts, credits their authors and sends the reader to the original post. It is
              not connected to X Corp, and it does not host posts.
            </li>
            <li>
              <span className="text-foreground">Not a complete index of X.</span> The archive holds
              what the curator chose; a post someone expected here is a suggestion, not an omission
              to be fixed by crawling.
            </li>
            <li>
              <span className="text-foreground">Not an endorsement.</span> A card marked Ad is paid
              advertising, not an editorial pick, and no sponsor chooses what else joins the
              archive.
            </li>
            <li>
              <span className="text-foreground">Not a company or a team.</span> One person writes,
              curates and maintains it.
            </li>
          </ul>
        </section>

        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">
            How the archive is chosen and kept
          </h2>
          <div className="mt-4 space-y-4 leading-relaxed">
            <p>
              Every post is added by hand to a Notion database: a link to the post, the category,
              the style tags. The site reads that database on the server, and a card's picture or
              clip is a copy served by a public delivery network — the archive asks no third-party
              API for a card, and opening one goes to the post on X. What that network sees is in
              the privacy policy.
            </p>
            <p>
              Opens are counted per UTC day to decide the Trending mark: a post needs at least five
              opens to be considered, each client gets four counted opens a day, and the client is
              the address the host saw, hashed with the day and cut to 64 bits — the address itself
              is not stored, and the daily hash and counts are deleted after the day ends. The
              search endpoint&apos;s rate limit keeps a two-minute hash of the address and the
              minute, never the address. Filters, searches and sponsor opens are counted as a day,
              an event and a label; no reader, session or free text.
            </p>
            <p>
              Rights stay with the authors. Each card links to the post where it was published, and
              a post is removed on the author's request.
            </p>
          </div>
        </section>

        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">Sources and status</h2>
          <div className="mt-4 space-y-4 leading-relaxed">
            <p>
              These facts were last reviewed against the site on {FACTS_REVIEWED_LABEL} by{" "}
              {SITE_AUTHOR}. The review only moves when a person has checked them again; a deploy
              does not touch it.
            </p>
            <p>
              Everything on this page can be checked without asking: the cards, the Ad labels, the
              publisher's profile at{" "}
              <a href={SITE_PUBLISHER_URL} target="_blank" rel="noreferrer" className={LINK}>
                {SITE_PUBLISHER_URL.replace("https://", "")}
              </a>
              , and the source in the repository. Crawlers are allowed everywhere on the site, which
              is why nothing here is hidden behind a script.
            </p>
            {/* The one machine interface the site has, where the facts about it are kept: an
                article that listed everything except how to ask would be the wrong kind of quiet. */}
            <p>
              An agent can search the archive instead of walking it:{" "}
              <span className="text-foreground">{`${SEARCH_PATH}?q=`}</span> answers the matching
              posts and the pages of the site as Markdown. How to call it — both methods, every
              status, the limits — is on the{" "}
              <a href={SEARCH_DOC_PATH} className={LINK}>
                search API page
              </a>
              .
            </p>
            <p>
              Corrections, submissions and sponsorship all go to one inbox:{" "}
              <a href={`mailto:${SITE_CONTACT}`} className={LINK}>
                {SITE_CONTACT}
              </a>
              .
            </p>
          </div>
        </section>

        <section className="mt-12">
          <h2 className="text-lg font-medium text-foreground">Questions about {SITE_NAME}</h2>
          <div className="mt-4 space-y-5">
            {FAQ.map((item) => (
              <div key={item.q}>
                <h3 className="font-medium text-foreground">{item.q}</h3>
                <p className="mt-1 leading-relaxed">{item.a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* The same date and the same way home, a third time: chrome for a reader of the page. */}
        <footer className="mt-14 border-t border-border/70 pt-5 text-sm" data-markdown="skip">
          <p>
            <span className="text-foreground">{SITE_NAME}</span> · site facts, reviewed{" "}
            <time dateTime={FACTS_REVIEWED}>{FACTS_REVIEWED_LABEL}</time> ·{" "}
            <a href="/" className={LINK}>
              back to the archive
            </a>
          </p>
        </footer>
      </div>
    </div>
  );
}
