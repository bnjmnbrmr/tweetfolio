/**
 * Drafts the X announcement for a batch that just went live on tweetfolio.
 *
 * Run: `bun run announce --total 108 <post link> [<post link> ...]`
 * Links can also come one per line on stdin. Options:
 *   --total <n>       archive size after the batch (left out of the draft when omitted)
 *   --count <n>       batch size, when it differs from the number of links handed in
 *   --top <n>         how many authors to tag (default 6, the biggest audiences)
 *   --highlight <s>   one short line naming a few highlights of the batch
 *
 * Follower counts come from the same public preview endpoint publishing uses
 * (api.fxtwitter.com), so no keys are needed. The script only prints the draft —
 * main post, link reply, character counts, and the full author ranking behind the
 * choice of mentions. Posting stays a human decision.
 */
import process from "node:process";

import {
  buildAnnouncement,
  rankAuthors,
  xLength,
  X_LIMIT,
  type BatchAuthor,
} from "../src/lib/announce";

interface Options {
  total?: number;
  count?: number;
  top?: number;
  highlight?: string;
  links: string[];
}

function parseArgs(argv: string[]): Options {
  const options: Options = { links: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    const next = () => argv[++i] ?? "";
    if (arg === "--total") options.total = Number(next());
    else if (arg === "--count") options.count = Number(next());
    else if (arg === "--top") options.top = Number(next());
    else if (arg === "--highlight") options.highlight = next();
    else if (arg.startsWith("--")) throw new Error(`Unknown option ${arg}`);
    else options.links.push(arg);
  }
  return options;
}

async function readStdinLinks(): Promise<string[]> {
  if (process.stdin.isTTY) return [];
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks)
    .toString("utf8")
    .split(/\s+/)
    .filter((word) => /status\/\d+/.test(word));
}

function postId(link: string): string {
  const match = /status\/(\d+)/.exec(link);
  if (!match?.[1]) throw new Error(`No post id in ${link}`);
  return match[1];
}

async function authorOf(link: string): Promise<BatchAuthor> {
  const response = await fetch(`https://api.fxtwitter.com/status/${postId(link)}`);
  if (!response.ok) throw new Error(`${link}: preview endpoint answered ${response.status}`);
  const data = (await response.json()) as {
    tweet?: { author?: { screen_name?: string; followers?: number } };
  };
  const author = data.tweet?.author;
  if (!author?.screen_name || typeof author.followers !== "number") {
    throw new Error(`${link}: preview endpoint named no author`);
  }
  return { handle: author.screen_name, followers: author.followers };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const links = options.links.length > 0 ? options.links : await readStdinLinks();
  if (links.length === 0) {
    console.error("Usage: bun run announce --total <archive size> <post link> [<post link> ...]");
    process.exit(1);
  }

  const authors: BatchAuthor[] = [];
  for (const link of links) {
    try {
      authors.push(await authorOf(link));
    } catch (error) {
      console.error(`Skipped: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (authors.length === 0) {
    console.error("No author could be looked up; no draft.");
    process.exit(1);
  }

  const ranked = rankAuthors(authors);
  console.log("Authors by followers:");
  for (const author of ranked) {
    console.log(`  ${String(author.followers).padStart(7)}  @${author.handle}`);
  }

  const { main: mainPost, reply } = buildAnnouncement({
    count: options.count ?? links.length,
    ...(options.total === undefined ? {} : { total: options.total }),
    authors,
    ...(options.highlight === undefined ? {} : { highlight: options.highlight }),
    ...(options.top === undefined ? {} : { maxMentions: options.top }),
  });

  console.log(`\nMain post (${xLength(mainPost)}/${X_LIMIT}):\n${mainPost}`);
  console.log(`\nReply (${xLength(reply)}/${X_LIMIT}):\n${reply}`);
}

await main();
