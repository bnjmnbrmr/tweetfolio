import { SITE_AUTHOR, SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/seo";

/*
 * The facts of the site itself, in one place, because they are stated twice: once for a reader
 * and once for a machine. Two hand-kept copies of "who publishes this" is how a site ends up
 * contradicting itself in an answer engine, which is exactly what this page exists to prevent.
 *
 * Everything here is checkable by opening the site: the archive, the sponsor cards marked "Ad",
 * the publisher's profiles, robots.txt. Nothing is a claim about reach, ranking or quality.
 */

/** Where the facts live. A short address of its own, because this page is meant to be quoted and a
 *  citation should be as short as the fact it carries. The legal sheet links to it. */
export const GROUNDING_PATH = "/grounding";

/* His own site's words for himself: a UX/UI designer at Syndicate Design AG while studying media
 * design at IU Hamburg. Not "independent" — he is employed, and the note says so too. */
export const SITE_PUBLISHER_ROLE = "UX/UI designer";

/* The work behind the title, as topics: the craft row spells them out for a reader, and the
 * person's markup carries them as skills for a machine. One list, so the two cannot come to say
 * different things. */
export const SITE_PUBLISHER_SKILLS = ["Framer", "SEO", "GEO"] as const;

/** The publisher's own site: the fact behind "made by". */
export const SITE_PUBLISHER_URL = "https://bremlo.uk";

/** One inbox for submissions, corrections and sponsorship. Stated visibly and in the markup. */
export const SITE_CONTACT = "hi@bremlo.uk";

/** The accounts that are the same person. Only identity references belong here. */
export const SITE_PROFILES = [
  { label: "X", href: "https://x.com/bremlo_" },
  { label: "GitHub", href: "https://github.com/thisisbremlo" },
  { label: "Behance", href: "https://www.behance.net/bremlo" },
  { label: "LinkedIn", href: "https://www.linkedin.com/in/benjamin-michael-bremer/" },
] as const;

/** When the site goes public. A date, not an address: nothing is published under a decided origin
 *  yet, and a launch date is a fact a reader can check, while a wrong url is one they cannot. */
export const PUBLISHED = "2026-12-09";
export const PUBLISHED_LABEL = "9 December 2026";

/** The date a person last read these facts against the site. Moves only after a review, never
 *  through a build or a deploy. */
export const FACTS_REVIEWED = "2026-12-18";
export const FACTS_REVIEWED_LABEL = "18 December 2026";

export type Fact = { label: string; value: string; href?: string };

/** Attribute and value, each one short enough to quote on its own. The page draws these as a
 *  definition list and the JSON-LD states the same values. */
export const CORE_FACTS: Fact[] = [
  {
    label: "Type",
    value: "A curated design archive: an editorial selection of posts about design published on X",
  },
  {
    label: "Publisher",
    value: `${SITE_AUTHOR} — ${SITE_PUBLISHER_ROLE}`,
    href: SITE_PUBLISHER_URL,
  },
  /* What the job title leaves out: the sites themselves, and the work of being found by an engine
   * — search and answer alike. The first skill is the craft, the rest are the finding of it. */
  {
    label: "Craft",
    value: `Websites in ${SITE_PUBLISHER_SKILLS[0]}, and the work of being found: ${SITE_PUBLISHER_SKILLS.slice(1).join(" and ")}`,
  },
  { label: "Published", value: PUBLISHED_LABEL },
  { label: "Language", value: "English" },
  { label: "Price", value: "Free to read, with no account and no sign-up" },
  {
    label: "Content",
    value: "Posts published on X, chosen by the curator; every card opens the original post",
  },
  { label: "Advertising", value: 'Paid placements, always labelled "Ad"' },
  { label: "Contact", value: SITE_CONTACT, href: `mailto:${SITE_CONTACT}` },
  { label: "Facts last reviewed", value: FACTS_REVIEWED_LABEL },
];

/** The questions a reader or an answer engine actually asks about this site. Kept short enough to
 *  be quoted whole, and answered the same way in the markup. */
export const FAQ = [
  {
    q: "Who publishes tweetfolio?",
    a: "tweetfolio is published by Benjamin Michael Bremer, a UX/UI designer. It is one person's editorial project, without a company or a team behind it.",
  },
  {
    q: "Is tweetfolio free?",
    a: "Yes. The archive is free to read, needs no account and no sign-up, and the posts it shows stay on X, where their authors published them.",
  },
  {
    q: "Is tweetfolio part of X?",
    a: "No. tweetfolio is independent and not affiliated with X Corp. It reads public posts and links to them; it does not host them or speak for the platform.",
  },
  {
    q: "Why does a card say Ad?",
    a: 'A card marked "Ad" is a paid placement: a sponsor paid for that spot, and it is advertising rather than a curated pick. The label is on every such card, before the click.',
  },
  {
    q: "Can I suggest a post?",
    a: "Yes. Send the link to hi@bremlo.uk; the curator reads every suggestion and decides, alone, what joins the archive.",
  },
] as const;

/** The description of the facts page itself, for the meta tag and the markup. */
export const PAGE_DESCRIPTION =
  "Site facts about tweetfolio: what the archive is, who publishes it, where the posts come from, how sponsorship is labelled and how to get in touch.";

/* The site and the page are named with the address they are published at, so an engine can cite
 * them without guessing which host it saw. The person stays a fragment: one person, one node,
 * referenced from both. */
const WEBSITE_ID = `${SITE_URL}/#website`;
const PERSON_ID = "#person";
const PAGE_ID = `${SITE_URL}${GROUNDING_PATH}#webpage`;

/**
 * The same facts the page shows, in the shape a crawler reads: the site, the person behind it, the
 * page itself with its review date, and the visible questions. Mirrored rather than extended —
 * every statement here appears in the text above it.
 */
export function groundingJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        url: SITE_URL,
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        inLanguage: "en",
        isAccessibleForFree: true,
        author: { "@id": PERSON_ID },
        publisher: { "@id": PERSON_ID },
      },
      {
        "@type": "Person",
        "@id": PERSON_ID,
        name: SITE_AUTHOR,
        jobTitle: SITE_PUBLISHER_ROLE,
        knowsAbout: [...SITE_PUBLISHER_SKILLS],
        url: SITE_PUBLISHER_URL,
        email: SITE_CONTACT,
        sameAs: SITE_PROFILES.map((profile) => profile.href),
      },
      {
        "@type": "WebPage",
        "@id": PAGE_ID,
        url: `${SITE_URL}${GROUNDING_PATH}`,
        name: `${SITE_NAME}: site facts`,
        description: PAGE_DESCRIPTION,
        datePublished: PUBLISHED,
        isPartOf: { "@id": WEBSITE_ID },
        about: { "@id": WEBSITE_ID },
        inLanguage: "en",
        dateModified: FACTS_REVIEWED,
        lastReviewed: FACTS_REVIEWED,
        reviewedBy: { "@id": PERSON_ID },
      },
      {
        "@type": "FAQPage",
        "@id": "#faq",
        isPartOf: { "@id": PAGE_ID },
        inLanguage: "en",
        mainEntity: FAQ.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    ],
  };
}
