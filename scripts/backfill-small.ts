/**
 * Fills in the 1200px small copies for pictures published before they existed.
 *
 * Run once: `bun run backfill:small`. The deployment's /admin page has the same job under
 * "Small copies" and needs no local keys; this script is the one-time run from the terminal for
 * when the admin page is not at hand. It reads Notion and commits to GitHub with the same
 * NOTION_API_KEY and GITHUB_TOKEN secrets the deployment uses, and resizes with Bun's built-in
 * image pipeline, so nothing has to be installed.
 *
 * Pictures are read from raw GitHub (not jsDelivr), committed beside the photo with the same
 * position prefix, and written into the row's Preview text; a picture whose copy would not be
 * smaller is skipped and named in the output. A failure on one picture or post does not stop the
 * rest — run it again to retry, and files already committed are reused.
 */
import { readFile } from "node:fs/promises";
import process from "node:process";

import { IMAGE_QUALITY } from "../src/lib/compress.server";
import { IMAGE_SMALL_WIDTH } from "../src/lib/responsive";
import {
  fillSmallCopies,
  readHostedFile,
  scanSmallCopies,
  type SmallEncoder,
} from "../src/lib/small-copies.server";

type BunImagePipeline = {
  resize(
    width: number,
    height?: number,
    options?: { withoutEnlargement?: boolean },
  ): BunImagePipeline;
  webp(options?: { quality?: number }): BunImagePipeline;
  bytes(): Promise<Uint8Array>;
};

type BunImageConstructor = new (input: Uint8Array) => BunImagePipeline;

/* Bun 1.3.14 ships Bun.Image; the project has no Bun type package, so the one shape used here is
 * declared locally instead of pulling a dependency in for a single script. */
const BunImage = (globalThis as unknown as { Bun?: { Image?: BunImageConstructor } }).Bun?.Image;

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
  const missing = ["NOTION_API_KEY", "GITHUB_TOKEN"].filter((name) => !process.env[name]);
  if (missing.length > 0) {
    console.error(
      `Set ${missing.join(" and ")} first, for example:\n` +
        "  NOTION_API_KEY=… GITHUB_TOKEN=… bun run backfill:small",
    );
    process.exit(1);
  }
}

/** Resizes the hosted main file with Bun.Image, or answers null when that did not make it smaller. */
function localSmall(image: BunImageConstructor): SmallEncoder {
  return async (mainPath) => {
    const main = await readHostedFile(mainPath);
    const bytes = await new image(main)
      .resize(IMAGE_SMALL_WIDTH, undefined, { withoutEnlargement: true })
      .webp({ quality: IMAGE_QUALITY })
      .bytes();
    return bytes.length > 0 && bytes.length < main.length ? { bytes, extension: "webp" } : null;
  };
}

async function main(): Promise<void> {
  if (!BunImage) {
    console.error("Bun.Image is missing. Use Bun 1.3.14 or newer for this script.");
    process.exit(1);
  }
  await configureEnv();
  const scan = await scanSmallCopies();
  if (scan.photos === 0) {
    console.log(`All ${scan.entries} entries already have their small copies.`);
    return;
  }
  console.log(
    `${scan.posts.length} posts, ${scan.photos} pictures have no small copy. Making them…\n`,
  );

  const makeSmall = localSmall(BunImage);
  let made = 0;
  let reused = 0;
  let skipped = 0;
  let commits = 0;
  let failedPictures = 0;
  let failedPosts = 0;

  for (const [index, post] of scan.posts.entries()) {
    const label = `[${index + 1}/${scan.posts.length}] ${post.link}`;
    try {
      const result = await fillSmallCopies(post, makeSmall);
      made += result.made;
      reused += result.reused;
      skipped += result.skipped;
      commits += result.commits;
      for (const failure of result.failed) {
        failedPictures += 1;
        console.error(`  ✗ picture ${failure.picture}: ${failure.reason}`);
      }
      console.log(
        `✓ ${label} — ${result.made} new, ${result.reused} reused, ${result.skipped} skipped`,
      );
    } catch (error) {
      failedPosts += 1;
      console.error(`✗ ${label} — ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  console.log(
    `\nDone: ${made} new small ${made === 1 ? "copy" : "copies"}, ${reused} reused, ` +
      `${skipped} skipped, ${commits} ${commits === 1 ? "commit" : "commits"}.`,
  );
  if (failedPictures > 0 || failedPosts > 0) {
    console.error(
      `${failedPictures} ${failedPictures === 1 ? "picture" : "pictures"} and ` +
        `${failedPosts} ${failedPosts === 1 ? "post" : "posts"} failed. Run it again to retry them.`,
    );
    process.exitCode = 1;
  }
}

await main();
