import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { SITE_NAME } from "@/lib/seo";

/* The page's own link style, the same one the facts page uses: a legal sheet, not a card. */
const LINK =
  "text-foreground underline decoration-foreground decoration-dotted decoration-[1.5px] underline-offset-[3px] transition-colors hover:text-[color:var(--link-hover)] hover:decoration-current focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden";

/* The page's controls wear the site's clothes: a rounded card-coloured field on the page colour
 * with a hairline ring (never a border, so focus does not shift the layout), the same shape the
 * archive's search box has, and the same solid/quiet button pair the wall uses. */
const BUTTON =
  "inline-flex items-center justify-center rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background transition hover:opacity-90 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden disabled:opacity-50";

const QUIET_BUTTON =
  "inline-flex items-center justify-center rounded-md bg-muted px-3 py-1.5 text-sm font-medium text-foreground ring-1 ring-border transition hover:bg-foreground/10 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden disabled:opacity-50";

const INPUT =
  "w-full rounded-lg bg-card px-3.5 py-2.5 text-[15px] text-foreground ring-1 ring-border transition placeholder:text-muted-foreground/70 focus-visible:ring-ring focus-visible:outline-hidden";

const NOTICE = "rounded-lg bg-card px-3.5 py-2.5 text-sm text-foreground ring-1 ring-border";

const DANGER_BUTTON =
  "inline-flex items-center justify-center rounded-md bg-destructive px-3 py-1.5 text-sm font-medium text-destructive-foreground transition hover:opacity-90 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden disabled:opacity-50";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: `${SITE_NAME}: admin` },
      // Nothing here is for a crawler, and no answer engine should quote a form.
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminPage,
});

type Status = "checking" | "in" | "out";

type Published = {
  id: string;
  link: string;
  items: number;
  files: string[];
  commits: number;
  /** True when the existing row was refreshed instead of a second one created. */
  updated: boolean;
  /** Duplicate rows for the same post that were moved to Notion's trash. */
  duplicatesRemoved: number;
  /** Old files the refreshed card no longer points at and that were removed. */
  replaced: number;
};

/** What the leftovers scan found, or what the delete step then removed. */
type Cleanup = {
  leftovers: { folder: string; id: string; files: number }[];
  /** Files across the leftover folders — or the files just removed. */
  files: number;
  /** Entries in Notion, which is what the scan compared the folders against. */
  entries: number;
  /** Set by the delete step only. */
  removed?: number;
  commits?: number;
};

/** What one entry's deletion would touch, as the server found it. */
type EntryScan = {
  id: string;
  link: string;
  pageId: string | null;
  folder: string | null;
  files: number;
};

type EntryRemoval = EntryScan & { commits: number };

/** What the small-copy scan found: posts whose pictures still lack a 1200px copy. */
type SmallScan = {
  posts: { id: string; pageId: string; link: string; photos: number }[];
  photos: number;
  entries: number;
};

/** What making the small copies of one post did. */
type SmallResult = {
  id: string;
  link: string;
  made: number;
  reused: number;
  skipped: number;
  failed: { picture: number; reason: string }[];
  commits: number;
  updated: boolean;
};

/** What the post-text scan found: rows whose words are missing. */
type TextScan = {
  posts: { id: string; pageId: string; link: string }[];
  entries: number;
  hasContent: boolean;
  /** Rows ticked as having no text on X; the scan skips them as done. */
  noText: number;
};

/** What adding one post's text did. */
type TextResult = { id: string; link: string; updated: boolean; noText?: boolean };

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const smallCopies = (count: number) => `${count} small ${count === 1 ? "copy" : "copies"}`;

function removalLabel(entry: EntryScan): string {
  if (entry.pageId && entry.folder) return "Delete row and media";
  return entry.pageId ? "Delete row" : "Delete media";
}

/** One line about a scan or a deletion, said with the numbers the server actually answered. */
function cleanupSummary(cleanup: Cleanup): string {
  if (typeof cleanup.removed === "number") {
    return `Deleted ${plural(cleanup.removed, "folder")} (${plural(cleanup.files, "file")}) in ${plural(cleanup.commits ?? 0, "commit")}.`;
  }
  if (cleanup.leftovers.length === 0) {
    return `Nothing to remove: all media belongs to one of the ${cleanup.entries} ${
      cleanup.entries === 1 ? "entry" : "entries"
    } in Notion.`;
  }
  return `${plural(cleanup.leftovers.length, "folder")}, ${plural(cleanup.files, "file")}, compared with ${cleanup.entries} ${
    cleanup.entries === 1 ? "entry" : "entries"
  }.`;
}

/** One line about a post-text scan: what is missing, or how many entries are already done. */
function textScanSummary(scan: TextScan): string {
  if (scan.entries === 0) return "No posts found in Notion.";
  if (scan.posts.length > 0) {
    return `${plural(scan.posts.length, "post")} ${scan.posts.length === 1 ? "has" : "have"} no post text yet.`;
  }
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
  } post text, and ${scan.noText} ${scan.noText === 1 ? "is" : "are"} marked as having no text on X.`;
}

/**
 * The owner's one screen: paste a link, and the post is resolved, its media hosted and its row
 * written into Notion; or sweep up the media an entry left behind when it left Notion. Everything
 * that needs a secret happens on the server — this page only carries the session cookie and words.
 */
function AdminPage() {
  const [status, setStatus] = useState<Status>("checking");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState<
    | "add"
    | "scan"
    | "clean"
    | "find"
    | "delete"
    | "category"
    | "tag"
    | "small-scan"
    | "small-run"
    | "text-scan"
    | "text-run"
    | null
  >(null);
  const [published, setPublished] = useState<Published | null>(null);
  const [cleanup, setCleanup] = useState<Cleanup | null>(null);
  const [deleteLink, setDeleteLink] = useState("");
  const [entry, setEntry] = useState<EntryScan | null>(null);
  const [removed, setRemoved] = useState<EntryRemoval | null>(null);
  const [smallScan, setSmallScan] = useState<SmallScan | null>(null);
  const [smallProgress, setSmallProgress] = useState<{
    done: number;
    total: number;
    made: number;
    failed: number;
  } | null>(null);
  const [smallSummary, setSmallSummary] = useState<string | null>(null);
  const [smallProblems, setSmallProblems] = useState<string[]>([]);
  const [textScan, setTextScan] = useState<TextScan | null>(null);
  const [textProgress, setTextProgress] = useState<{
    done: number;
    total: number;
    updated: number;
    failed: number;
  } | null>(null);
  const [textSummary, setTextSummary] = useState<string | null>(null);
  const [textProblems, setTextProblems] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  /* The options the data source offers, read with the session check: the form can only pick a
   * category or tag Notion already knows, because a select cannot be set to a value it lacks. */
  const [categories, setCategories] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [optionsNote, setOptionsNote] = useState<string | null>(null);
  const [category, setCategory] = useState("");
  const [chosenTags, setChosenTags] = useState<string[]>([]);
  /* Whether the data source has the column at all — a column with no options still needs its
   * "+ new" control, so the list being empty cannot be the test. */
  const [hasCategory, setHasCategory] = useState(false);
  const [hasTags, setHasTags] = useState(false);
  const [adding, setAdding] = useState<"category" | "tag" | null>(null);
  const [categoryDraft, setCategoryDraft] = useState("");
  const [tagDraft, setTagDraft] = useState("");
  /* Told under the field when the name is already an option — otherwise reusing one looks like
   * creating it, and the field would close before the mistake is visible. */
  const [duplicate, setDuplicate] = useState<{
    kind: "category" | "tag";
    message: string;
  } | null>(null);

  useEffect(() => {
    const failure = new URLSearchParams(window.location.search).get("error");
    if (failure) {
      setError(
        failure === "not-allowed"
          ? "That GitHub account is not the owner's. Nice try, though."
          : "Sign in failed. GitHub may just be shy — try again.",
      );
    }
    fetch("/admin/api", { credentials: "same-origin" })
      .then(
        (response) =>
          response.json() as Promise<{
            signedIn?: boolean;
            categories?: string[];
            tags?: string[];
            hasCategory?: boolean;
            hasTags?: boolean;
            optionsError?: string;
          }>,
      )
      .then((data) => {
        setStatus(data.signedIn ? "in" : "out");
        setCategories(data.categories ?? []);
        setTags(data.tags ?? []);
        setOptionsNote(data.optionsError ?? null);
        setHasCategory(Boolean(data.hasCategory));
        setHasTags(Boolean(data.hasTags));
      })
      .catch(() => setStatus("out"));
  }, []);

  const send = useCallback(async (body: Record<string, unknown>) => {
    const response = await fetch("/admin/api", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      const detail = data["error"];
      throw new Error(
        typeof detail === "string" ? detail : `The server answered ${response.status}.`,
      );
    }
    return data;
  }, []);

  async function add(event: FormEvent) {
    event.preventDefault();
    setBusy("add");
    setError(null);
    setPublished(null);
    try {
      const data = await send({
        action: "add",
        link,
        category: category || undefined,
        tags: chosenTags,
      });
      setPublished(data["published"] as Published);
      setLink("");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(null);
    }
  }

  async function scan() {
    setBusy("scan");
    setError(null);
    setCleanup(null);
    try {
      const data = await send({ action: "leftovers" });
      setCleanup(data["cleanup"] as Cleanup);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(null);
    }
  }

  async function clean() {
    setBusy("clean");
    setError(null);
    try {
      const data = await send({ action: "cleanup" });
      // The server re-scanned before deleting; its list is the one that went, so the page keeps
      // the numbers of the removal and drops the folders that no longer exist.
      setCleanup({ ...(data["cleanup"] as Cleanup), leftovers: [] });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(null);
    }
  }

  async function scanSmall() {
    setBusy("small-scan");
    setError(null);
    setSmallScan(null);
    setSmallSummary(null);
    setSmallProblems([]);
    try {
      const data = await send({ action: "small-scan" });
      setSmallScan(data["small"] as SmallScan);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(null);
    }
  }

  async function runSmall() {
    if (!smallScan || smallScan.posts.length === 0) return;
    setBusy("small-run");
    setError(null);
    setSmallSummary(null);
    setSmallProblems([]);
    const total = smallScan.posts.length;
    let made = 0;
    let reused = 0;
    let skipped = 0;
    let commits = 0;
    let updated = 0;
    let failedPictures = 0;
    let failedPosts = 0;
    const problems: string[] = [];
    setSmallProgress({ done: 0, total, made: 0, failed: 0 });
    try {
      for (const [index, post] of smallScan.posts.entries()) {
        try {
          const data = await send({ action: "small-run", id: post.id, pageId: post.pageId });
          const result = data["small"] as SmallResult;
          made += result.made;
          reused += result.reused;
          skipped += result.skipped;
          commits += result.commits;
          if (result.updated) updated += 1;
          for (const failure of result.failed) {
            failedPictures += 1;
            problems.push(`${post.link} · picture ${failure.picture}: ${failure.reason}`);
          }
        } catch (problem) {
          failedPosts += 1;
          problems.push(
            `${post.link}: ${problem instanceof Error ? problem.message : String(problem)}`,
          );
        }
        setSmallProgress({
          done: index + 1,
          total,
          made,
          failed: failedPictures + failedPosts,
        });
      }
    } finally {
      setBusy(null);
      setSmallProgress(null);
    }
    setSmallScan(null);
    setSmallSummary(
      [
        `Made ${smallCopies(made)} for ${updated} of ${total} ${total === 1 ? "post" : "posts"} in ${plural(commits, "commit")}.`,
        reused > 0
          ? `${plural(reused, "file")} already in the repository ${reused === 1 ? "was" : "were"} reused.`
          : "",
        skipped > 0
          ? `${plural(skipped, "picture")} ${skipped === 1 ? "was" : "were"} already small enough.`
          : "",
        problems.length > 0 ? `${plural(problems.length, "problem")}:` : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
    setSmallProblems([
      ...problems.slice(0, 10),
      ...(problems.length > 10 ? [`…and ${problems.length - 10} more.`] : []),
    ]);
  }

  async function scanText() {
    setBusy("text-scan");
    setError(null);
    setTextScan(null);
    setTextSummary(null);
    setTextProblems([]);
    try {
      const data = await send({ action: "text-scan" });
      setTextScan(data["texts"] as TextScan);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(null);
    }
  }

  async function runText() {
    if (!textScan || textScan.posts.length === 0) return;
    setBusy("text-run");
    setError(null);
    setTextSummary(null);
    setTextProblems([]);
    const total = textScan.posts.length;
    let updated = 0;
    let unchanged = 0;
    let marked = 0;
    let failed = 0;
    const problems: string[] = [];
    setTextProgress({ done: 0, total, updated: 0, failed: 0 });
    try {
      for (const [index, post] of textScan.posts.entries()) {
        try {
          const data = await send({ action: "text-run", id: post.id, pageId: post.pageId });
          const result = data["texts"] as TextResult;
          if (result.noText) marked += 1;
          else if (result.updated) updated += 1;
          else unchanged += 1;
        } catch (problem) {
          failed += 1;
          problems.push(
            `${post.link}: ${problem instanceof Error ? problem.message : String(problem)}`,
          );
        }
        setTextProgress({ done: index + 1, total, updated, failed });
      }
    } finally {
      setBusy(null);
      setTextProgress(null);
    }
    setTextScan(null);
    setTextSummary(
      [
        `Added post text to ${updated} of ${total} ${total === 1 ? "post" : "posts"}.`,
        unchanged > 0
          ? `${plural(unchanged, "post")} already ${unchanged === 1 ? "had its" : "had their"} text.`
          : "",
        marked > 0
          ? `${plural(marked, "post")} ${marked === 1 ? "has" : "have"} no text on X and ${
              marked === 1 ? "was" : "were"
            } marked as done.`
          : "",
        problems.length > 0 ? `${plural(problems.length, "problem")}:` : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
    setTextProblems([
      ...problems.slice(0, 10),
      ...(problems.length > 10 ? [`…and ${problems.length - 10} more.`] : []),
    ]);
  }

  async function findEntry(event: FormEvent) {
    event.preventDefault();
    setBusy("find");
    setError(null);
    setEntry(null);
    setRemoved(null);
    try {
      const data = await send({ action: "entry", link: deleteLink });
      if (data["entry"]) setEntry(data["entry"] as EntryScan);
      else setError("That link matches no Notion entry and no media folder.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(null);
    }
  }

  async function deleteEntry() {
    setBusy("delete");
    setError(null);
    try {
      const data = await send({ action: "delete-entry", link: deleteLink });
      setRemoved(data["entry"] as EntryRemoval);
      setEntry(null);
      setDeleteLink("");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(null);
    }
  }

  async function addOption(kind: "category" | "tag") {
    setBusy(kind);
    setError(null);
    setDuplicate(null);
    try {
      const data = await send({
        action: "option",
        kind,
        name: kind === "category" ? categoryDraft : tagDraft,
      });
      const options = (data["options"] as string[]) ?? [];
      const option = data["option"] as string;
      if (data["created"] !== true) {
        // The field stays open with the typed name, so it can be corrected or the name read.
        setDuplicate({
          kind,
          message: `${kind === "category" ? "Category" : "Tag"} "${option}" already exists — pick it from the list instead.`,
        });
        return;
      }
      if (kind === "category") {
        setCategories(options);
        setCategory(option);
        setCategoryDraft("");
      } else {
        setTags(options);
        // The new tag is the reason the field was opened, so it starts picked.
        setChosenTags((current) => (current.includes(option) ? current : [...current, option]));
        setTagDraft("");
      }
      setAdding(null);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(null);
    }
  }

  async function signOut() {
    await send({ action: "logout" }).catch(() => undefined);
    setStatus("out");
  }

  return (
    <div className="min-h-screen bg-background text-[15px] text-muted-foreground">
      <div className="mx-auto w-full max-w-[640px] px-4 py-12 sm:py-16">
        <p className="text-sm">
          <a href="/" className={LINK}>
            ← {SITE_NAME}
          </a>
        </p>

        <h1 className="mt-8 text-2xl leading-tight font-medium text-foreground">Publish a post</h1>
        <p className="mt-1 text-sm">Admin · one link in, one card out</p>
        <p className="mt-4 leading-relaxed">
          Paste a post link and pick what it needs. If the post is already in the archive, its row
          and card are refreshed in place — no second row is created.
        </p>

        {status === "checking" ? <p className="mt-8">Checking the session…</p> : null}

        {status === "out" ? (
          <div className="mt-8 space-y-4">
            <p className="leading-relaxed">
              Somehow you found the back office. Nothing to read here: this page only manages the
              archive, and GitHub checks that you are the owner before the door opens. If this is
              not you, no harm done — the archive is out front.
            </p>
            <a href="/admin/auth" className={QUIET_BUTTON}>
              Sign in with GitHub
            </a>
            {error ? <p className={NOTICE}>{error}</p> : null}
          </div>
        ) : null}

        {status === "in" ? (
          <>
            <form onSubmit={add} className="mt-8">
              <label htmlFor="link" className="text-foreground">
                Post link
              </label>
              <input
                id="link"
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="https://x.com/…/status/…"
                autoComplete="off"
                spellCheck={false}
                className={`${INPUT} mt-2`}
              />

              {hasCategory ? (
                <>
                  <div className="mt-5 flex items-center justify-between gap-3">
                    <label htmlFor="category" className="text-foreground">
                      Category
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setDuplicate(null);
                        setAdding(adding === "category" ? null : "category");
                      }}
                      disabled={busy !== null}
                      className={LINK}
                    >
                      + new
                    </button>
                  </div>
                  <div className="relative mt-2">
                    <select
                      id="category"
                      value={category}
                      onChange={(event) => setCategory(event.target.value)}
                      className={`${INPUT} appearance-none pr-10`}
                    >
                      <option value="">No category</option>
                      {categories.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                    {/* The same padding the text gets, on the side the chevron sits on. */}
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 16 16"
                      fill="none"
                      className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    >
                      <path
                        d="M4 6l4 4 4-4"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>
                  {adding === "category" ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        value={categoryDraft}
                        onChange={(event) => {
                          setCategoryDraft(event.target.value);
                          setDuplicate(null);
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== "Enter") return;
                          event.preventDefault();
                          void addOption("category");
                        }}
                        placeholder="New category"
                        aria-label="New category"
                        autoComplete="off"
                        className={`${INPUT} min-w-0 flex-1`}
                      />
                      <button
                        type="button"
                        onClick={() => void addOption("category")}
                        disabled={busy !== null || categoryDraft.trim() === ""}
                        className={QUIET_BUTTON}
                      >
                        {busy === "category" ? "Adding…" : "Add"}
                      </button>
                      {duplicate?.kind === "category" ? (
                        <p className="w-full text-sm text-destructive">{duplicate.message}</p>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : null}

              {hasTags ? (
                <fieldset className="mt-5">
                  <legend className="text-foreground">Tags</legend>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {tags.map((name) => {
                      const picked = chosenTags.includes(name);
                      return (
                        <button
                          key={name}
                          type="button"
                          aria-pressed={picked}
                          onClick={() =>
                            setChosenTags((current) =>
                              picked ? current.filter((tag) => tag !== name) : [...current, name],
                            )
                          }
                          className={`rounded-md px-2.5 py-1 text-xs font-bold transition focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden ${
                            picked
                              ? "bg-foreground text-background"
                              : "bg-muted text-foreground hover:bg-foreground/12"
                          }`}
                        >
                          {name}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setDuplicate(null);
                        setAdding(adding === "tag" ? null : "tag");
                      }}
                      disabled={busy !== null}
                      className={LINK}
                    >
                      + new
                    </button>
                  </div>
                  {adding === "tag" ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        value={tagDraft}
                        onChange={(event) => {
                          setTagDraft(event.target.value);
                          setDuplicate(null);
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== "Enter") return;
                          event.preventDefault();
                          void addOption("tag");
                        }}
                        placeholder="New tag"
                        aria-label="New tag"
                        autoComplete="off"
                        className={`${INPUT} min-w-0 flex-1`}
                      />
                      <button
                        type="button"
                        onClick={() => void addOption("tag")}
                        disabled={busy !== null || tagDraft.trim() === ""}
                        className={QUIET_BUTTON}
                      >
                        {busy === "tag" ? "Adding…" : "Add"}
                      </button>
                      {duplicate?.kind === "tag" ? (
                        <p className="w-full text-sm text-destructive">{duplicate.message}</p>
                      ) : null}
                    </div>
                  ) : null}
                </fieldset>
              ) : null}

              {optionsNote ? <p className="mt-3 text-sm">{optionsNote}</p> : null}

              <div className="mt-6 flex items-center gap-3">
                <button
                  type="submit"
                  disabled={busy !== null || link.trim() === ""}
                  className={BUTTON}
                >
                  {busy === "add" ? "Publishing…" : "Publish"}
                </button>
                <button type="button" onClick={signOut} disabled={busy !== null} className={LINK}>
                  Sign out
                </button>
              </div>
            </form>

            {published ? (
              <div className="mt-8 border-t border-border/70 pt-5">
                <p className="text-foreground">
                  {published.updated ? "Updated" : "Published"} {published.id}
                </p>
                <p className="mt-1">
                  <a href={published.link} target="_blank" rel="noreferrer" className={LINK}>
                    {published.link}
                  </a>
                </p>
                <p className="mt-2">
                  {published.items > 1
                    ? `Carousel of ${published.items} items`
                    : "One picture or clip"}
                  {", "}
                  {published.files.length} file{published.files.length === 1 ? "" : "s"} hosted in{" "}
                  {published.commits} commit{published.commits === 1 ? "" : "s"}
                  {published.commits === 0 ? " (everything was already in the repository)" : ""}
                </p>
                {published.duplicatesRemoved > 0 ? (
                  <p className="mt-2">
                    {plural(published.duplicatesRemoved, "duplicate row")} moved to Notion&apos;s
                    trash.
                  </p>
                ) : null}
                {published.replaced > 0 ? (
                  <p className="mt-2">{plural(published.replaced, "old file")} removed.</p>
                ) : null}
                <p className="mt-2">
                  {published.updated
                    ? "The existing Notion row was updated instead of adding a second one."
                    : "In Notion."}{" "}
                  On the site on the next load — the stored archive is dropped.
                </p>
              </div>
            ) : null}

            <div className="mt-12 border-t border-border/70 pt-5">
              <h2 className="text-lg font-medium text-foreground">Leftovers</h2>
              <p className="mt-2 leading-relaxed">
                Media whose post is no longer in Notion: a deleted entry leaves its files in the
                repository, where jsDelivr keeps serving them. The scan only reads; deleting asks
                Notion again first and then removes the folders that are still orphaned.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={scan}
                  disabled={busy !== null}
                  className={QUIET_BUTTON}
                >
                  {busy === "scan" ? "Scanning…" : "Scan for leftovers"}
                </button>
                {cleanup && cleanup.leftovers.length > 0 ? (
                  <button
                    type="button"
                    onClick={clean}
                    disabled={busy !== null}
                    className={DANGER_BUTTON}
                  >
                    {busy === "clean"
                      ? "Deleting…"
                      : `Delete ${plural(cleanup.leftovers.length, "folder")}`}
                  </button>
                ) : null}
              </div>
              {cleanup ? (
                <div className="mt-3 text-sm">
                  <p>{cleanupSummary(cleanup)}</p>
                  {cleanup.leftovers.length > 0 ? (
                    <ul className="mt-2 space-y-1">
                      {cleanup.leftovers.slice(0, 20).map((folder) => (
                        <li key={folder.folder} className="truncate">
                          {folder.folder} · {plural(folder.files, "file")}
                        </li>
                      ))}
                      {cleanup.leftovers.length > 20 ? (
                        <li>…and {cleanup.leftovers.length - 20} more</li>
                      ) : null}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="mt-12 border-t border-border/70 pt-5">
              <h2 className="text-lg font-medium text-foreground">Small copies</h2>
              <p className="mt-2 leading-relaxed">
                Posts published before the 1200px copy existed load only their full-size picture on
                a phone. Scanning reads Notion and changes nothing. Making the copies asks
                Cloudflare Images for each missing 1200px picture, commits the files to the
                repository and writes them into the row&apos;s Preview text.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={scanSmall}
                  disabled={busy !== null}
                  className={QUIET_BUTTON}
                >
                  {busy === "small-scan" ? "Scanning…" : "Scan small copies"}
                </button>
                {smallScan && smallScan.photos > 0 ? (
                  <button
                    type="button"
                    onClick={runSmall}
                    disabled={busy !== null}
                    className={BUTTON}
                  >
                    {busy === "small-run"
                      ? "Making copies…"
                      : `Make ${smallCopies(smallScan.photos)}`}
                  </button>
                ) : null}
              </div>
              {smallScan ? (
                <p className="mt-3 text-sm">
                  {smallScan.photos === 0
                    ? smallScan.entries === 0
                      ? "No posts found in Notion."
                      : smallScan.entries === 1
                        ? "The one entry already has its small copies."
                        : `All ${smallScan.entries} entries already have their small copies.`
                    : `${plural(smallScan.posts.length, "post")} with ${plural(smallScan.photos, "picture")} ${smallScan.posts.length === 1 ? "has" : "have"} no small copy yet.`}
                </p>
              ) : null}
              {smallProgress ? (
                <p className="mt-3 text-sm" role="status">
                  Making small copies… {smallProgress.done} of {smallProgress.total} posts
                  {smallProgress.made > 0 ? ` · ${plural(smallProgress.made, "new file")}` : ""}
                  {smallProgress.failed > 0 ? ` · ${plural(smallProgress.failed, "problem")}` : ""}
                </p>
              ) : null}
              {smallSummary ? (
                <div className="mt-3 text-sm">
                  <p>{smallSummary}</p>
                  {smallProblems.length > 0 ? (
                    <ul className="mt-2 space-y-1">
                      {smallProblems.map((problem, index) => (
                        <li key={index} className="break-words">
                          {problem}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="mt-12 border-t border-border/70 pt-5">
              <h2 className="text-lg font-medium text-foreground">Post texts</h2>
              <p className="mt-2 leading-relaxed">
                Some earlier rows only carry their author&apos;s @handle as the title, so the list
                showed the handle again instead of the post&apos;s words. Scanning reads Notion and
                changes nothing. Adding texts creates a Content column when the data source has
                none, reads each missing post text from X and writes it into the row. A post with no
                text on X is marked in the No text on X checkbox column instead, so later scans skip
                it.
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={scanText}
                  disabled={busy !== null}
                  className={QUIET_BUTTON}
                >
                  {busy === "text-scan" ? "Scanning…" : "Scan post texts"}
                </button>
                {textScan && textScan.posts.length > 0 ? (
                  <button
                    type="button"
                    onClick={runText}
                    disabled={busy !== null}
                    className={BUTTON}
                  >
                    {busy === "text-run"
                      ? "Adding texts…"
                      : `Add ${plural(textScan.posts.length, "post text")}`}
                  </button>
                ) : null}
              </div>
              {textScan ? (
                <div className="mt-3 text-sm">
                  <p>{textScanSummary(textScan)}</p>
                  {textScan.posts.length > 0 && textScan.noText > 0 ? (
                    <p className="mt-1 text-muted-foreground">
                      {plural(textScan.noText, "post")} without text on X{" "}
                      {textScan.noText === 1 ? "is" : "are"} already marked as done.
                    </p>
                  ) : null}
                  {textScan.posts.length > 0 && !textScan.hasContent ? (
                    <p className="mt-1 text-muted-foreground">
                      The data source has no content column yet; adding a post text creates a
                      Content column, and a post without text creates a No text on X checkbox.
                    </p>
                  ) : null}
                </div>
              ) : null}
              {textProgress ? (
                <p className="mt-3 text-sm" role="status">
                  Adding post texts… {textProgress.done} of {textProgress.total} posts
                  {textProgress.failed > 0 ? ` · ${plural(textProgress.failed, "problem")}` : ""}
                </p>
              ) : null}
              {textSummary ? (
                <div className="mt-3 text-sm">
                  <p>{textSummary}</p>
                  {textProblems.length > 0 ? (
                    <ul className="mt-2 space-y-1">
                      {textProblems.map((problem, index) => (
                        <li key={index} className="break-words">
                          {problem}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="mt-12 border-t border-border/70 pt-5">
              <h2 className="text-lg font-medium text-foreground">Delete an entry</h2>
              <p className="mt-2 leading-relaxed">
                Paste a post link and find it first: the scan shows the Notion row and the media
                folder it would remove. Nothing is deleted until you confirm.
              </p>
              <form onSubmit={findEntry} className="mt-4">
                <label htmlFor="delete-link" className="text-foreground">
                  Post link
                </label>
                <input
                  id="delete-link"
                  value={deleteLink}
                  onChange={(event) => setDeleteLink(event.target.value)}
                  placeholder="https://x.com/…/status/…"
                  autoComplete="off"
                  spellCheck={false}
                  className={`${INPUT} mt-2`}
                />
                <div className="mt-3">
                  <button
                    type="submit"
                    disabled={busy !== null || deleteLink.trim() === ""}
                    className={QUIET_BUTTON}
                  >
                    {busy === "find" ? "Looking…" : "Find entry"}
                  </button>
                </div>
              </form>

              {entry ? (
                <div className={`${NOTICE} mt-4`}>
                  <p className="text-foreground">{entry.link}</p>
                  <p className="mt-1">
                    {entry.pageId ? "Notion row found" : "No Notion row"}
                    {" · "}
                    {entry.folder
                      ? `${entry.folder} (${plural(entry.files, "file")})`
                      : "no media folder"}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={deleteEntry}
                      disabled={busy !== null}
                      className={DANGER_BUTTON}
                    >
                      {busy === "delete" ? "Deleting…" : removalLabel(entry)}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEntry(null)}
                      disabled={busy !== null}
                      className={LINK}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}

              {removed ? (
                <p className={`${NOTICE} mt-4`}>
                  Deleted {removed.link}.{" "}
                  {removed.pageId ? "The Notion row is in the trash." : "There was no row left."}{" "}
                  {removed.files > 0
                    ? `${plural(removed.files, "file")} removed in ${plural(removed.commits, "commit")}.`
                    : "No files were left to remove."}
                </p>
              ) : null}
            </div>
          </>
        ) : null}

        {error && status === "in" ? <p className={`mt-6 ${NOTICE}`}>{error}</p> : null}
      </div>
    </div>
  );
}
