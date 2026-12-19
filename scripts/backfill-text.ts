/**
 * Fills in the real post texts for rows whose only title text is the author's @handle.
 *
 * Run once: `bun run backfill:text`. The deployment's /admin page has the same job under
 * "Post texts" and needs no local keys; this script is the one-time run from the terminal for when
 * the admin page is not at hand. It reads and writes Notion with the same NOTION_API_KEY the
 * deployment uses; no GitHub token is needed because no file changes.
 *
 * A Content rich-text column is added to the data source when none exists. Each post's text is
 * read from the preview endpoint and written into its row; a row that already has text is left
 * alone. A post with no text on X (only pictures or clips) gets a tick in the No text on X
 * checkbox column instead, so later scans skip it. A failure on one post does not stop the rest —
 * run it again to retry it.
 */
import { readFile } from "node:fs/promises";
import process from "node:process";

import { fillPostText, scanPostTexts } from "../src/lib/post-texts.server";

async function configureEnv(): Promise<void> {
  if (!process.env["NOTION_DATA_SOURCE_ID"]) {
    try {
      const toml = await readFile(new URL("../wrangler.toml", import.meta.url), "utf8");
      const match = /^\s*NOTION_DATA_SOURCE_ID\s*=\s*"([^"]+)"/m.exec(toml);
      if (match?.[1]) process.env["NOTION_DATA_SOURCE_ID"] = match[1];
    } catch {
      // wrangler.toml is optional here; Notion then finds the first shared data source.
    }
  }
  if (!process.env["NOTION_API_KEY"]) {
    console.error(
      `Set NOTION_API_KEY first, for example:\n  NOTION_API_KEY=… bun run backfill:text`,
    );
    process.exit(1);
  }
}

function scanDoneMessage(scan: Awaited<ReturnType<typeof scanPostTexts>>): string {
  if (scan.entries === 0) return "No posts found in Notion.";
  if (scan.entries === 1) {
    return scan.noText === 1
      ? "The one entry has no text on X and is marked as done."
      : "The one entry already has its post text.";
  }
  if (scan.noText === 0) return `All ${scan.entries} entries already have their post texts.`;
  const withText = scan.entries - scan.noText;
  if (withText === 0)
    return `All ${scan.entries} entries have no text on X and are marked as done.`;
  return `All ${scan.entries} entries are done: ${withText} ${
    withText === 1 ? "has its" : "have their"
  } post text, and ${scan.noText} ${
    scan.noText === 1 ? "has" : "have"
  } no text on X and ${scan.noText === 1 ? "is" : "are"} marked as done.`;
}

async function main(): Promise<void> {
  await configureEnv();
  const scan = await scanPostTexts();
  if (scan.posts.length === 0) {
    console.log(scanDoneMessage(scan));
    return;
  }
  console.log(
    `${scan.posts.length} ${scan.posts.length === 1 ? "post has" : "posts have"} no post text. Adding them…\n`,
  );
  if (scan.noText > 0) {
    console.log(
      `${scan.noText} ${scan.noText === 1 ? "post without text on X is" : "posts without text on X are"} already marked as done and skipped.\n`,
    );
  }
  if (!scan.hasContent) {
    console.log(
      'The data source has no content column yet; the first added text adds a Content column to Notion. A post without text is marked in a "No text on X" checkbox column.\n',
    );
  }

  let updated = 0;
  let unchanged = 0;
  let marked = 0;
  let failedPosts = 0;

  for (const [index, post] of scan.posts.entries()) {
    const label = `[${index + 1}/${scan.posts.length}] ${post.link}`;
    try {
      const result = await fillPostText(post);
      if (result.noText) {
        marked += 1;
        console.log(`✓ ${label} — no text on X, marked as done`);
      } else if (result.updated) {
        updated += 1;
        console.log(`✓ ${label}`);
      } else {
        unchanged += 1;
        console.log(`✓ ${label} — already had text`);
      }
    } catch (error) {
      failedPosts += 1;
      console.error(`✗ ${label} — ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  console.log(
    `\nDone: ${updated} of ${scan.posts.length} ${scan.posts.length === 1 ? "post" : "posts"} updated${
      unchanged > 0 ? `, ${unchanged} already had text` : ""
    }${
      marked > 0
        ? `, ${marked} had no text on X and ${marked === 1 ? "was" : "were"} marked as done`
        : ""
    }.`,
  );
  if (failedPosts > 0) {
    console.error(
      `${failedPosts} ${failedPosts === 1 ? "post" : "posts"} failed. Run it again to retry them.`,
    );
    process.exitCode = 1;
  }
}

await main();
