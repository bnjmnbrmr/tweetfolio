/* One description for the page, the Open Graph card and whatever an answer engine quotes,
 * because three drifting versions of the same sentence is how a site stops being one thing.
 * It leads with the words people search for (design gallery, design inspiration, design
 * references, UI/UX) and then says the factual part an engine needs to cite it: hand-picked
 * posts from X, chosen by a designer. 154 characters, so Google shows it whole. */
export const SITE_DESCRIPTION =
  "tweetfolio: a hand-picked design gallery of the best posts on X. Design inspiration, interface details and design references, curated by a UX/UI designer.";

/* Lowercase, deliberately: the name is set that way everywhere it appears, and nothing else
 * on the site follows it. */
export const SITE_NAME = "tweetfolio";

/* One spelling of the author for every surface: the meta tag and the JSON-LD both read this,
 * so the byline cannot end up as "bremlo" in one place and "Benjamin" in another. */
export const SITE_AUTHOR = "Benjamin Michael Bremer";

/* The one address the site is published at. Every absolute URL the markup states is built from
 * it, so a move means one edit here and nowhere else. */
export const SITE_URL = "https://tweetfolio.fyi";

/* The 1200x630 card every content page names as its link preview. It is one file in public/,
 * not a per-page render: the mark and the archive do not change with the route. */
export const SOCIAL_IMAGE = `${SITE_URL}/social-preview.png`;
export const SOCIAL_IMAGE_ALT =
  "The tweetfolio bird mark beside the line: Just a side project. See you here tomorrow.";

/* The preview tags a content page adds beside its own title and description. Kept out of the
 * root head on purpose: a page that sets no preview would inherit the root's and show the
 * wrong words beside the right picture. */
export function socialMeta() {
  return [
    { property: "og:image", content: SOCIAL_IMAGE },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { property: "og:image:alt", content: SOCIAL_IMAGE_ALT },
    { property: "og:image:type", content: "image/png" },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:image", content: SOCIAL_IMAGE },
    { name: "twitter:image:alt", content: SOCIAL_IMAGE_ALT },
  ];
}

/* The same three facts as the description, in the shape a crawler can read. */
export const SITE_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: SITE_NAME,
  description: SITE_DESCRIPTION,
  url: SITE_URL,
  author: { "@type": "Person", name: SITE_AUTHOR },
};
