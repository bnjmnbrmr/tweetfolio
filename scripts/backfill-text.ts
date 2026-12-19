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
 * alone. A failure on one post does not stop the rest — run it again to retry it.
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

async function main(): Promise<void> {
  await configureEnv();
  const scan = await scanPostTexts();
  if (scan.posts.length === 0) {
    console.log(
      scan.entries === 1
        ? "The one entry already has its post text."
        : `All ${scan.entries} entries already have their post texts.`,
    );
    return;
  }
  console.log(
    `${scan.posts.length} ${scan.posts.length === 1 ? "post has" : "posts have"} no post text. Adding them…\n`,
  );
  if (!scan.hasContent) {
    console.log(
      "The data source has no content column yet; the first added text adds a Content column to Notion.\n",
    );
  }

  let updated = 0;
  let unchanged = 0;
  let failedPosts = 0;

  for (const [index, post] of scan.posts.entries()) {
    const label = `[${index + 1}/${scan.posts.length}] ${post.link}`;
    try {
      const result = await fillPostText(post);
      if (result.updated) updated += 1;
      else unchanged += 1;
      console.log(`✓ ${label}${result.updated ? "" : " — already had text"}`);
    } catch (error) {
      failedPosts += 1;
      console.error(`✗ ${label} — ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  console.log(
    `\nDone: ${updated} of ${scan.posts.length} ${scan.posts.length === 1 ? "post" : "posts"} updated${
      unchanged > 0 ? `, ${unchanged} already had text` : ""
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
