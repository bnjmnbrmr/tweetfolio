import { SITE_AUTHOR, SITE_NAME, SITE_URL, socialMeta } from "@/lib/seo";
import { PAGE_DESCRIPTION, SITE_CONTACT } from "@/lib/site-facts";

/*
 * One spelling of who publishes the site, for every legal page. The address is the one from the
 * publisher's own legal notice, and the email is the single inbox the rest of the site already
 * names — a second address here would be a second place for a request to get lost.
 */

/** The date a person last read these pages against the site. Moves only after a review. */
export const LEGAL_UPDATED = "2026-12-18";

/** The same date as a reader reads it, derived from the one above: two hand-kept copies drift. */
export const LEGAL_UPDATED_LABEL = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
}).format(new Date(`${LEGAL_UPDATED}T00:00:00Z`));

export const OPERATOR = {
  name: SITE_AUTHOR,
  street: "Gartenstraße 58a",
  city: "29525 Uelzen",
  country: "Germany",
  email: SITE_CONTACT,
} as const;

export type LegalPageLink = {
  path: string;
  /** The page's name: its heading, its entry in the legal sheet and in a sibling's footer. */
  label: string;
  /** The document title, which adds the site's name to the heading. */
  title: string;
  description: string;
};

/**
 * The legal pages, in the order a reader might need them. The policies come first, and the site
 * facts page closes the list because it answers the questions the others raise.
 *
 * This is the only list: the legal sheet on the archive, each page's own footer and the page's
 * heading all read it, so an entry cannot exist in one place and be missing in another.
 */
export const LEGAL_PAGES: readonly LegalPageLink[] = [
  {
    path: "/legal",
    label: "Legal notice",
    title: `Legal notice — ${SITE_NAME}`,
    description: `Who publishes ${SITE_NAME}, how to reach them, and the provider information required by § 5 DDG and § 18(2) MStV.`,
  },
  {
    path: "/privacy",
    label: "Privacy policy",
    title: `Privacy policy — ${SITE_NAME}`,
    description: `What ${SITE_NAME} processes when you read it: hosting logs, interaction counts, the daily Trending count, the search limit, your shelf and the submission form. No account, no tracking cookies, no analytics product.`,
  },
  {
    path: "/copyright",
    label: "Copyright policy",
    title: `Copyright policy — ${SITE_NAME}`,
    description: `Who owns the posts and pictures in the ${SITE_NAME} archive, what you may do with the site, and how credit and removal work.`,
  },
  {
    path: "/takedown",
    label: "Takedown policy",
    title: `Takedown policy — ${SITE_NAME}`,
    description: `How an author or rights holder asks for a card to be removed from ${SITE_NAME}, what to send, and what happens next.`,
  },
  {
    path: "/terms",
    label: "Terms of use",
    title: `Terms of use — ${SITE_NAME}`,
    description: `The rules for reading ${SITE_NAME}: acceptable use, links, advertising, availability and liability.`,
  },
  {
    path: "/grounding",
    label: "Site facts",
    title: `${SITE_NAME}: site facts`,
    /* The facts page owns its own description; repeating it here is how the sheet and the page
       end up promising two different things. */
    description: PAGE_DESCRIPTION,
  },
];

/** The page at a path, so a route names its own address once and the head reads the rest. */
export function legalPage(path: string): LegalPageLink {
  const page = LEGAL_PAGES.find((each) => each.path === path);
  if (!page) throw new Error(`Unknown legal page: ${path}`);
  return page;
}

/**
 * The head of a legal page: its own title and description, and its own address as the canonical —
 * each policy is a page, not a section of the archive, so it says where it lives.
 */
export function legalHead(page: LegalPageLink) {
  return {
    meta: [
      { title: page.title },
      { name: "description", content: page.description },
      { property: "og:title", content: page.title },
      { property: "og:description", content: page.description },
      { property: "og:type", content: "article" },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:url", content: `${SITE_URL}${page.path}` },
      ...socialMeta(),
      { name: "author", content: SITE_AUTHOR },
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}${page.path}` }],
  };
}
