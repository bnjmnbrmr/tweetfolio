/**
 * Files into the repository, in as few commits as the size allows.
 *
 * One post can carry four pictures plus a poster. Uploading each through the contents API would
 * make four or five separate commits for one card, and a commit is not free: the ref moves, the
 * branch gets a new history entry, and the Pages build sees a push each time. So the files of one
 * post are written as blobs and then landed in a single commit through the trees API.
 *
 * A post whose files are too large for one commit is split into packages by total size, each its
 * own commit — a push that GitHub accepts is worth more than a tidy history. Nothing here touches
 * a file it was not given: the tree is based on the branch's current tree and only adds paths.
 */
const API = "https://api.github.com";
const REPO = "bnjmnbrmr/tweetfolio";
const BRANCH = "main";
/** GitHub takes a 100 MB file; staying well below keeps one slow upload from failing a package. */
const MAX_BATCH_BYTES = 8 * 1024 * 1024;
/** The trees API accepts more, but a smaller package retries faster when one upload fails. */
const MAX_BATCH_FILES = 20;

export type MediaBlob = { path: string; bytes: Uint8Array };

function token(): string {
  const value = process.env["GITHUB_TOKEN"];
  if (!value) throw new Error("GITHUB_TOKEN is not set");
  return value;
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

/** The few fields of an answer this module reads; GitHub sends far more. */
type GithubAnswer = {
  sha?: string;
  object?: { sha?: string };
  /** A commit names one tree by sha; a tree listing answers with the entries themselves. */
  tree?: { sha?: string } | { path?: string; type?: string; sha?: string }[];
  truncated?: boolean;
};

// The REST API addresses everything under the repository: without `/repos/{owner}/{repo}` GitHub
// answers 404 for a path like `/git/ref/heads/main`, which reads like a missing branch.
async function github(path: string, init: RequestInit = {}): Promise<GithubAnswer> {
  const response = await fetch(`${API}/repos/${REPO}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token()}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
      "user-agent": "tweetfolio",
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(60_000),
  });
  const body = await response.text();
  if (!response.ok)
    throw new Error(
      `GitHub ${init.method ?? "GET"} ${path} answered ${response.status}: ${body.slice(0, 200)}`,
    );
  return body ? (JSON.parse(body) as GithubAnswer) : {};
}

/** The tree a commit points at — never a listing's entries, only the commit's single sha. */
function treeShaOf(answer: GithubAnswer): string | undefined {
  return Array.isArray(answer.tree) ? undefined : answer.tree?.sha;
}

/** A sha GitHub must have named; an answer without one cannot be used to build the next request. */
function shaOf(answer: GithubAnswer, what: string): string {
  if (!answer.sha) throw new Error(`GitHub answered without a ${what} sha.`);
  return answer.sha;
}

/** Files grouped into as few commits as the byte and file budgets allow. */
export function packages(files: MediaBlob[]): MediaBlob[][] {
  const out: MediaBlob[][] = [];
  let current: MediaBlob[] = [];
  let bytes = 0;
  for (const file of files) {
    const tooBig = bytes + file.bytes.length > MAX_BATCH_BYTES;
    const tooMany = current.length >= MAX_BATCH_FILES;
    if (current.length > 0 && (tooBig || tooMany)) {
      out.push(current);
      current = [];
      bytes = 0;
    }
    current.push(file);
    bytes += file.bytes.length;
  }
  if (current.length > 0) out.push(current);
  return out;
}

async function commitPackage(files: MediaBlob[], message: string): Promise<void> {
  const ref = await github(`/git/ref/heads/${BRANCH}`);
  const parent = ref.object?.sha;
  if (!parent) throw new Error("The branch has no head to build on.");
  const parentCommit = await github(`/git/commits/${parent}`);
  // A tree without this base would hold only the new files, so a missing one stops the commit
  // rather than emptying the repository's other paths from it.
  const baseTree = treeShaOf(parentCommit);
  if (!baseTree) throw new Error("The head commit has no tree to build on.");

  const blobs: { path: string; sha: string }[] = [];
  for (const file of files) {
    const blob = await github("/git/blobs", {
      method: "POST",
      body: JSON.stringify({ content: base64(file.bytes), encoding: "base64" }),
    });
    blobs.push({ path: file.path, sha: shaOf(blob, "blob") });
  }

  const tree = await github("/git/trees", {
    method: "POST",
    body: JSON.stringify({
      base_tree: baseTree,
      tree: blobs.map(({ path, sha }) => ({ path, mode: "100644", type: "blob", sha })),
    }),
  });
  const commit = await github("/git/commits", {
    method: "POST",
    body: JSON.stringify({ message, tree: shaOf(tree, "tree"), parents: [parent] }),
  });
  await github(`/git/refs/heads/${BRANCH}`, {
    method: "PATCH",
    body: JSON.stringify({ sha: shaOf(commit, "commit"), force: false }),
  });
}

/**
 * Writes every file, one commit per package, and answers how many commits that took. The number is
 * what the caller reports: a post over the size budget really does land in more than one commit, and
 * saying "one" there would be a small lie about what happened in the repository.
 */
export async function commitMedia(files: MediaBlob[], message: string): Promise<number> {
  if (files.length === 0) return 0;
  const parts = packages(files);
  let written = 0;
  for (const [index, part] of parts.entries()) {
    const suffix = parts.length > 1 ? ` (${index + 1}/${parts.length})` : "";
    await commitPackage(part, `${message}${suffix}`);
    written += 1;
  }
  return written;
}

/**
 * Every file path on the branch under `prefix`, from one recursive tree listing.
 *
 * A truncated listing is refused rather than trusted: paths missing from a cut answer would read
 * as files that do not exist, and a decision about what to delete cannot be made on half a tree.
 */
export async function filesUnder(prefix: string): Promise<string[]> {
  const ref = await github(`/git/ref/heads/${BRANCH}`);
  const head = ref.object?.sha;
  if (!head) throw new Error("The branch has no head to read.");
  const commit = await github(`/git/commits/${head}`);
  const tree = treeShaOf(commit);
  if (!tree) throw new Error("The head commit has no tree to read.");
  const listing = await github(`/git/trees/${tree}?recursive=1`);
  if (listing.truncated) {
    throw new Error("GitHub cut the repository tree short, so nothing was deleted.");
  }
  const entries = Array.isArray(listing.tree) ? listing.tree : [];
  return entries
    .filter(
      (entry) =>
        entry.type === "blob" && typeof entry.path === "string" && entry.path.startsWith(prefix),
    )
    .map((entry) => entry.path as string);
}

/**
 * Deletes the given paths in one commit, based on the branch's current tree.
 *
 * A tree entry with `sha: null` removes that path; everything else is carried over from the base,
 * so a deletion never touches a file it was not given. The ref moves without force: if someone
 * published while this ran, the commit is refused instead of overwriting their work.
 */
export async function removePaths(paths: string[], message: string): Promise<void> {
  if (paths.length === 0) return;
  const ref = await github(`/git/ref/heads/${BRANCH}`);
  const parent = ref.object?.sha;
  if (!parent) throw new Error("The branch has no head to build on.");
  const parentCommit = await github(`/git/commits/${parent}`);
  const baseTree = treeShaOf(parentCommit);
  if (!baseTree) throw new Error("The head commit has no tree to build on.");
  const tree = await github("/git/trees", {
    method: "POST",
    body: JSON.stringify({
      base_tree: baseTree,
      tree: paths.map((path) => ({ path, mode: "100644", type: "blob", sha: null })),
    }),
  });
  const commit = await github("/git/commits", {
    method: "POST",
    body: JSON.stringify({ message, tree: shaOf(tree, "tree"), parents: [parent] }),
  });
  await github(`/git/refs/heads/${BRANCH}`, {
    method: "PATCH",
    body: JSON.stringify({ sha: shaOf(commit, "commit"), force: false }),
  });
}
