/**
 * Responsive picture sizes. One place for the widths the publish pipeline writes and the browser
 * picks from, so the candidates in a `srcset` cannot drift from the files that actually exist.
 */

/** The widest a card's picture needs to be, and the cap on the main hosted file. */
export const IMAGE_MAX_WIDTH = 1600;

/** The smaller copy. Wide enough that a 3x phone showing a ~356px card (3 × 356 ≈ 1068px) still
 *  picks it over the 1600px main file; 2x phones and 1x screens take it too. */
export const IMAGE_SMALL_WIDTH = 1200;

/* The display sizes the wall's `sizes` attributes describe: a card column is about 356px wide in
 * the two-column wall, and one full-width column below `sm`. */
export const CARD_IMAGE_SIZES = "(min-width: 640px) 356px, calc(100vw - 32px)";
export const PREVIEW_IMAGE_SIZES = "300px";
export const PEEK_IMAGE_SIZES = "84vw";
export const THUMB_IMAGE_SIZES = "36px";

/**
 * The `srcset` of a picture that has a small copy: the small file is the 1200 candidate, the main
 * file the 1600 cap. Without a small copy there is nothing to choose between and the attribute
 * stays off, so an older row simply loads its one file.
 */
export function photoSrcSet(item: { src: string; small?: string | null }): string | undefined {
  if (!item.small) return undefined;
  return `${item.small} ${IMAGE_SMALL_WIDTH}w, ${item.src} ${IMAGE_MAX_WIDTH}w`;
}
