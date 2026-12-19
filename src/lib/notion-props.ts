/**
 * The Notion property names that two modules have to agree on.
 *
 * The archive reads a row and the publish pipeline writes one; a name only one of them knows is a
 * column that silently stops working. They live here, in a module with no server imports, so both
 * sides can read them — and so a rename is one edit rather than two that drift.
 */

/** The owner's own copy of the post text, which the search and card descriptions read. */
export const CONTENT_PROP_RE = /^(content|text|post|post ?text|tweet|caption|body|inhalt)$/i;

/** The column `/admin` writes the resolved card into. One JSON value, not five columns. */
export const PREVIEW_PROP_RE = /^(preview|vorschau)$/i;

/** The checkbox that marks a post with no words on X, so the text scan skips it. */
export const NO_TEXT_PROP_RE = /^no text(?: on x)?$/i;
