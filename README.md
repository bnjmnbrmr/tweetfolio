# tweetfolio

A hand-picked archive of design posts from X. Notion is the desk the curator works at; the site
turns that database into a masonry wall of pictures and clips, and every card opens the post where
its author published it.

**Live:** [tweetfolio.fyi](https://tweetfolio.fyi) · **Publisher:** [bremlo.uk](https://bremlo.uk) ·
**Stack:** TanStack Start · React 19 · Vite 8 · Tailwind 4 · Cloudflare Pages · Bun

---

## Contents

- [At a glance](#at-a-glance)
- [How it fits together](#how-it-fits-together)
- [Routes](#routes)
- [The archive data](#the-archive-data)
- [The media pipeline](#the-media-pipeline)
- [Reading the archive](#reading-the-archive)
- [Interaction counts and Trending](#interaction-counts-and-trending)
- [Submissions](#submissions)
- [Publishing from /admin](#publishing-from-admin)
- [Legal pages](#legal-pages)
- [Privacy by design](#privacy-by-design)
- [Environment and bindings](#environment-and-bindings)
- [Development](#development)
- [Testing](#testing)
- [Deployment](#deployment)
- [Project map](#project-map)
- [Gotchas that cost a deploy](#gotchas-that-cost-a-deploy)

---

## At a glance

|                      |                                                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **What it is**       | A curated, read-only design archive — a selection, not a feed                                                               |
| **Who publishes it** | One person; there is no company, team or account system for readers                                                         |
| **Data source**      | A Notion data source read server-side with an integration secret                                                            |
| **Media**            | Copied once at publish time into a public GitHub repository, served by jsDelivr                                             |
| **Hosting**          | Cloudflare Pages (Nitro `cloudflare-pages` preset), one KV namespace for the archive cache and one D1 database for Trending |
| **Reader tracking**  | No cookies, no analytics product, no third-party scripts; see [Privacy by design](#privacy-by-design)                       |
| **Money**            | Paid placements labelled **Ad**; the sponsor never chooses what is curated                                                  |
| **Legal**            | Five policies plus a site-facts page, all generated from one shared list                                                    |

---

## How it fits together

```
                  ┌───────────────────────────┐
   curator ──────►│ Notion data source        │
                  └────────────┬──────────────┘
                               │ one server-side read per refresh
                               ▼
                  ┌───────────────────────────┐
                  │ KV: archive:v1            │  post rows + media URLs
                  └────────────┬──────────────┘
                               │ served to a cold instance before Notion is asked
                               ▼
                  ┌───────────────────────────┐
                  │ D1: today's Trending      │  opens per post + client handles, UTC day only
                  └───────────────────────────┘
   reader ───────► Cloudflare Pages Worker (TanStack Start SSR) ───► HTML + hydration
                               │
        ┌──────────────────────┼───────────────────────────┬────────────────────────┐
        ▼                      ▼                           ▼                        ▼
  jsDelivr CDN          POST /submit.api            server log              x.com/<author>/status/<id>
  public GitHub repo    grabby.savault.de           [event] lines           the original post
  media/<author>/<post> (form entries)              no reader id
```

Nothing in the reading path calls an API to draw a card. The archive is resolved on the server, the
pictures are files, and the only third parties a reader's browser touches are the host itself and
the delivery network that serves the media.

---

## Routes

| Path                                            | Kind    | Purpose                                                                     |
| ----------------------------------------------- | ------- | --------------------------------------------------------------------------- |
| `/`                                             | Page    | The archive: fan, filters, search, grid/list, shelf                         |
| `/grounding`                                    | Page    | Site facts in prose and JSON-LD — the page an answer engine may quote       |
| `/legal`                                        | Page    | Legal notice (Impressum, § 5 DDG / § 18(2) MStV)                            |
| `/privacy`                                      | Page    | Privacy policy, section by section against the code                         |
| `/copyright`                                    | Page    | Copyright policy: authorship, hosted previews, permitted use                |
| `/takedown`                                     | Page    | How an author gets a card removed                                           |
| `/terms`                                        | Page    | Terms of use                                                                |
| `/admin`                                        | Page    | Publisher-only: paste a link, pick category and tags, write the row,        |
|                                                 |         | sweep up media whose entry left Notion                                      |
| `/admin/auth`                                   | Handler | GitHub OAuth callback (only `bnjmnbrmr` is accepted)                        |
| `/admin/api`                                    | Handler | Admin actions used by the page                                              |
| `/submit.api`                                   | Handler | Same-origin door for the submission form                                    |
| `/robots.txt`                                   | Handler | Allows every crawler, declares Content Signals, names the sitemap           |
| `/sitemap.xml`                                  | Handler | Every public page, built from the request's origin, dated per reviewed page |
| `/.well-known/agent-skills/index.json`          | Handler | The Agent Skills discovery index: one skill, digested                       |
| `/.well-known/agent-skills/tweetfolio/SKILL.md` | Handler | That skill: how to read the archive, and what it does not offer             |

Routing is file-based: the file name is the URL. A dot outside brackets becomes a path separator,
which is why the handlers are named `submit[.]api.ts` and not `submit.api.ts` — `/submit.api` has to
stay one segment. `src/lib/routes.test.ts` asserts exactly that, because two production 404s came
from getting it wrong.

---

## The archive data

The post list comes from a Notion data source (the first one shared with the integration, or the id
in `NOTION_DATA_SOURCE_ID`), queried directly against `api.notion.com`.

### Notion properties

Use these names and types. Each type is read once, so one field per type: a second `rich_text`
property or a second checkbox is ignored, not merged.

| Property     | Type         | Needed       | Read as                                                                      |
| ------------ | ------------ | ------------ | ---------------------------------------------------------------------------- |
| `Name`       | Title        | yes          | The card's title. `/admin` fills it with the author's `@handle`; a title     |
|              |              |              | that is only an `@handle` is never read as the post's words.                 |
| `Link`       | URL          | yes          | The post. Any `url` property holding an x.com/twitter.com status link works. |
| `Preview`    | Rich text    | for `/admin` | The published card: jsDelivr URLs of the downloaded media.                   |
| `Content`    | Rich text    | no           | The post's words, read by the search and card descriptions. `/admin` adds    |
|              |              |              | a `Content` column when the data source has none and writes them there       |
|              |              |              | (`content`, `text`, `post`, `tweet`, … are accepted). The list view does     |
|              |              |              | not print them.                                                              |
| `Featured`   | Checkbox     | no           | Marks a post for the hero fan (`Pinned`/`Pin` accepted too).                 |
| `Tags`       | Multi-select | no           | The card's tag row and the tags a reader can filter by. `/admin` offers      |
|              |              |              | the options the column has; **+ new** adds one to the column.                |
| `Category`   | Select       | no           | The category tabs above the wall. `/admin` offers its options; **+ new**     |
|              |              |              | adds one to the column.                                                      |
| `Added date` | Date         | no           | Sits on the timeline; falls back to the post's own date. `/admin` stamps     |
|              |              |              | the day it publishes, in UTC.                                                |

The database must be shared with the integration (**···** → **Connections**), or every id answers
`404 object_not_found` and the site says it cannot load posts.

### The archive cache

The resolved archive — every row plus the preview of each post — is one JSON value in KV
(`archive:v1`, binding `ARCHIVE_KV`, and the first of `ARCHIVE_KV`/`CACHE_KV`/`TRENDING_KV`/`KV` the
runtime finds).

Every copy names the generation it was built under (`archive:epoch`), and a request compares that
key before trusting either its own memory or KV. Publishing or deleting starts a new generation:
a refresh that is already running writes its result under the old one and is refused, and a warm
instance notices the change on its next request — so the first reload after a change shows it. A
missing generation key means "never invalidated" and copies written under it stay valid.

- Younger than **5 minutes**: served as it is.
- Older: served while a refresh replaces it behind the response (`ctx.waitUntil`).
- Older than **6 hours**: the page says it is showing the last saved copy.
- Missing: one awaited rebuild.

Free-plan sizing is comfortable: one small value, written a handful of times an hour, read once per
cold instance. The value is kept for 14 days and then dropped if nothing refreshes it.

---

## The media pipeline

A post's media is resolved **once**, when it is published from `/admin` — never at read time.

1. The server resolves the post through the public preview endpoint and names every picture or clip.
2. Each file is downloaded and committed under `media/<author>/<post>/` — one folder per author, one
   per post, one file per medium. A carousel numbers its pictures `1-photo…4-photo`; a clip brings
   `video-…` and `poster-…`. Each name carries a hash, so forty posts by one author make forty
   folders and no two posts can collide.
3. Pictures are re-encoded through Cloudflare Images: width capped at **1600 px**, WebP at quality
   **82**, plus a second **1200 px** copy (`1-small-…`) for cards on narrow screens (wide enough
   that a 3x phone card still picks it over the 1600 px file). Where a Worker
   has an `IMAGES` binding it is used; on Pages the re-encode rides the outbound fetch
   (`cf: { image: … }`). Only when neither answers does the pipeline host X's `large` variant as it
   arrived — the file extension says which happened (`.webp` re-encoded, `.jpg` not), and a file
   that was not re-encoded has no small copy. The browser picks between the two copies with
   `srcset` and `sizes` (see `src/lib/responsive.ts`), so a phone on a narrow or slow connection
   does not have to download the large file.
4. A clip is **not** re-encoded (the Workers runtime has no video encoder): it ships as it arrives, or
   is refused above **20 MB** with its size in the message.
5. The files of one post land in **one commit** through the trees API, split into packages of at most
   **8 MB** when a post is too large for a single push.
6. jsDelivr serves the committed files, and their URLs are written into the row's `Preview` column.

Pictures published before the small copy existed are filled in from `/admin` → **Small copies** (or
once from the terminal with `bun run backfill:small`, described below). A scan reads Notion and
names the posts whose pictures still lack one; making the copies reads each hosted main file from
raw GitHub, asks Cloudflare Images for the 1200px WebP (no request goes to X), commits it beside
the photo as `small-…`/`1-small-…` with the same position prefix, and patches the row's `Preview`
text in place. A picture whose stored width is already 1200px or less needs no second file and is
left out of the scan; a copy that would not be smaller than its main file is skipped; a failed
picture is reported and left for the next run, and a small file already in the repository is
reused rather than committed twice.

The repository has to stay **public**, or jsDelivr cannot serve `media/`. Free-plan Images includes
5,000 unique transformations a month, then $0.50 per 1,000; the pipeline always asks for the same
two widths and the same quality, so re-publishing a post is not billed again.

---

## Reading the archive

- **Filters** — category tabs and style tags, both read from Notion's own options.
- **Search** — post text, author names, handles, tags and categories, forgiving a single typo. The
  only thing recorded about a search is how many characters were typed.
- **Order and view** — curated order or newest first; grid or list. A list row names the author,
  the Trending mark, the date and the shelf button, never the post's words, and previews a card
  under the pointer.
- **Shelf** — saved post ids in `localStorage` (`tweetfolio.shelf`, up to 200). A shelf can be shared
  as `?shelf=id-…`, which is the only time it leaves the device.
- **Sponsors** — in the intro list, the sticky rail and every ninth grid card, always labelled **Ad**
  and linked with `utm_source=tweetfolio`. The sponsor list is `src/lib/sponsors.ts`; the fan card is a
  snapshot of their `og:image`, written by `bun run sponsors:cards`.

---

## Interaction counts and Trending

Three posts per UTC day carry a **Trending** mark, at least 5 opens each, so a quiet day marks
nothing.

- Counts live in a small **Cloudflare D1** database (binding `TRENDING_DB`, also accepted as `DB`),
  shared by every instance and kept for the UTC day only. The first request of a new UTC day
  deletes the finished day's rows. The tables are created on first use, so there is no migration
  step.
- Free-plan sizing: D1 allows **100,000 rows written** and **5 million rows read** a day. A thousand
  readers, each using the four counted opens a day they are allowed, cost at most about eight
  thousand writes and a few thousand reads. KV would not do: its free plan allows only 1,000 writes
  a day, which a thousand readers pass before lunch.
- Without a database binding (local development, or a deployment whose database is not created
  yet) the counts fall back to the memory of the instance that received the opens; they then reset
  with a deploy and are not shared.
- Each client gets **4 counted opens a day**, deliberately below the 5-open floor, so one script
  cannot carry a post onto the mark. The allowance and the post's count are written in one
  statement each; a capped open writes nothing.
- The client is the address the host saw, hashed with the UTC day (`SHA-256`, cut to 64 bits,
  `src/lib/client-id.server.ts`). It cannot be reversed and means nothing tomorrow; only the daily
  hash is stored with its counter, never the address, and it is deleted with the day's rows.
- An open only counts for an id the archive currently shows.

The automated search endpoint (`/.well-known/search`) allows 30 searches a minute per address. It
counts them in KV under a hash of the address and the minute (`SHA-256`, cut to 64 bits,
`src/lib/search.server.ts`), kept for two minutes; the address itself is not written.

Filters, searches, post opens and sponsor opens are written as one JSON line each
(`[event] {...}`) to the host's log — the event, its handful of properties, the timestamp. No
reader, no session, no free text.

---

## Submissions

The form on the archive posts to `/submit.api` on the same origin; the server makes the single call
to the submission service at `grabby.savault.de` and passes on **the link only** — the browser never
talks to that service, so no reader IP, cookie or browser string reaches it. The answer the reader
sees is the real one: a rejected link, a challenge, an upstream error or a timeout is reported as an
error, never as a thank-you.

The service keeps **each submission for 90 days** and then deletes it — one constant,
`SUBMISSION_RETENTION_DAYS` in [`src/lib/submission.ts`](src/lib/submission.ts), which the privacy
policy, the terms and a test against this README all read. Changing the service's retention means
changing that line and nothing else.

---

## Publishing from `/admin`

`/admin` is the only way a post enters the archive, and the only place that talks to X.

1. **Sign in with GitHub.** The callback is `<origin>/admin/auth`, and only the login `bnjmnbrmr`
   is accepted — anyone else is refused before a session exists. The session is a signed cookie
   (`tf_admin`, 7 days, HttpOnly, Secure, SameSite=Lax) signed with the OAuth client secret.
2. **Paste the post link, pick a category and tags.** The form offers only the options the data
   source has; its **+ new** buttons add a category or tag to the column itself (the complete option
   list is written back, so no existing option is lost), which is what lets the next publish use it.
   A name that already exists, whatever the case, is reported instead of being added again.
   The server resolves the link, downloads every picture or clip, commits under
   `media/<author>/<post>/` and writes the jsDelivr URLs into `Preview`. The title is the author's
   `@handle`, the post's words go into the `Content` column (added to the data source when none
   exists yet), the picked category and tags are written, and `Added date` is stamped with today
   in UTC.

   **Publishing a link that is already in the data source updates that row in place** — no second
   row is created, so no card is drawn twice. The existing category, tags and `Added date` stay
   unless new choices are picked, files already in the repository are not committed again, and old
   files the refreshed card no longer points at are removed afterwards.

3. **Reload.** Writing the row drops the stored archive (`forgetArchive` in
   `src/lib/tweets.server.ts` clears both the instance's copy and KV), so the next load rebuilds
   the wall with the card in it — no five-minute wait. From then on the card is drawn from the row.

A row that predates `/admin` and has no stored card renders as “Preview unavailable” rather than
disappearing; publishing it again refreshes the row and fills the card.

### Post texts

Rows published before the `Content` column existed carry only the author's `@handle` as their
title; the archive refuses that title as the post's words, and the list view never prints the
words. Filling them in makes the search and card descriptions read the real post. **Scan post
texts** reads Notion and lists the rows without words; **Add N post texts** then reads each
missing post's text from X and writes it into its row, one post per request so the page can show
progress and no request exceeds the host's limits (`src/lib/post-texts.server.ts`). A `Content`
rich-text column is added to the data source when none exists; the stored archive is dropped after
each row so the next load already reads the words.
A row that already has text is left alone, and a failure is reported and left for the next run.
A post can be only pictures or clips and have no words on X: its row gets a tick in the
`No text on X` checkbox column (added when missing), and later scans skip ticked rows and count
them as done. Publishing a post without words also ticks that box, so a new media-only post never
shows up as missing.

The same job runs once from a terminal with `bun run backfill:text` (`scripts/backfill-text.ts`).
It needs `NOTION_API_KEY` in the environment (`NOTION_DATA_SOURCE_ID` is read from `wrangler.toml`
when it is not set); no GitHub token is needed because no file changes. A failed post is listed at
the end and the command exits non-zero — run it again to retry.

### Small copies

**Scan small copies** reads Notion and lists the posts with pictures that have no 1200px copy yet;
**Make N small copies** then fills them one post per request, so the page can show progress and no
request exceeds the host's limits. Pictures whose stored width is already 1200px or less are left
out of the scan — the pipeline never enlarges a picture, so their main file is already the small
one (the 4:3 size that stands in for an unknown width is not treated as a real width). For each
remaining picture the action reads the hosted main file (raw GitHub first, jsDelivr as fallback),
asks Cloudflare Images for the 1200px WebP through whichever route the deployment uses (the
`IMAGES` binding or `cf.image` on the fetch), checks that the answer really is a WebP no wider than
1200px, commits it to the repository with the fingerprint in its name, and only then patches the
row's `Preview` text; the stored archive is dropped afterwards (`src/lib/small-copies.server.ts`).
An answer that came back with the full width, or something that is not WebP, is reported as a
problem instead of being stored; a copy that is not smaller than its main file is skipped and
counted in the summary. A record that would exceed Notion's 1,900-character limit stops that post
before any file is committed.

The same job runs once from a terminal with `bun run backfill:small` (`scripts/backfill-small.ts`,
using Bun's built-in `Bun.Image`), for when the admin page is not at hand. It needs
`NOTION_API_KEY` and `GITHUB_TOKEN` in the environment; `NOTION_DATA_SOURCE_ID` is read from
`wrangler.toml` when it is not set. A failed picture or post is listed at the end and the command
exits non-zero — run it again to retry, and files already committed are reused.

### Leftovers

Deleting an entry in Notion does not delete its files: `media/<author>/<post>/` stays in the
repository and jsDelivr keeps serving it. **Scan for leftovers** compares the post ids the data
source still holds with the folders under `media/` and lists the folders that belong to no entry;
**Delete** asks Notion again before it removes anything, then deletes those files in commits of at
most 500 (`src/lib/cleanup.server.ts`). A scan that reads no entries at all is refused — that would
make every folder look like a leftover — and a row without a preview still counts as an entry, so
its files are never swept.

### Delete an entry

Pasting a link into **Delete an entry** finds the row and the media folder first, shows both, and
deletes only on the second click: the row is moved to Notion's trash (the API has no permanent
delete), then its files are removed. The row goes first on purpose — if Notion refuses, no file is
touched and the card keeps working; files a failed delete leaves behind are found by the leftovers
scan. As soon as the row is trashed a new archive generation is written and the stored copy is
dropped (`invalidateArchive` in `src/lib/archive-cache.server.ts`), so the next request rebuilds the
wall without that card instead of serving it for another five minutes. A link that matches no row
and no folder answers **404**.

---

## Legal pages

The archive carries five policies and one facts page. All of them are generated from a single list in
[`src/lib/legal.ts`](src/lib/legal.ts) — `LEGAL_PAGES` — and drawn by one shell,
[`src/components/legal-page.tsx`](src/components/legal-page.tsx).

| Page             | Module                     | What it establishes                                                                     |
| ---------------- | -------------------------- | --------------------------------------------------------------------------------------- |
| Legal notice     | `src/routes/legal.tsx`     | Provider under § 5 DDG, content responsibility under § 18(2) MStV, liability, § 36 VSBG |
| Privacy policy   | `src/routes/privacy.tsx`   | Every processing path in this repository, its legal basis and its retention             |
| Copyright policy | `src/routes/copyright.tsx` | Authors keep their work; what the hosted preview is; what may be reused                 |
| Takedown policy  | `src/routes/takedown.tsx`  | What to send, where, the 7-day ceiling, author-wide removal                             |
| Terms of use     | `src/routes/terms.tsx`     | Acceptable use, links, advertising, availability, liability                             |
| Site facts       | `src/routes/grounding.tsx` | The prose version of the facts, mirrored as JSON-LD                                     |

The list is the only source of truth. The legal sheet on the archive
([`src/routes/index.tsx`](src/routes/index.tsx)), each policy's heading and each policy's footer
read `LEGAL_PAGES`, so an entry cannot exist in the sheet and be missing as a page — or the other
way round. Adding a policy is one entry plus one route file:

```ts
// src/lib/legal.ts
{ path: "/cookies", label: "Cookie policy", title: `Cookie policy — ${SITE_NAME}`, description: "…" }
```

```tsx
// src/routes/cookies.tsx
const PAGE = legalPage("/cookies");

export const Route = createFileRoute("/cookies")({
  head: () => legalHead(PAGE),
  component: () => <LegalPage page={PAGE}>…</LegalPage>,
});
```

`LegalPage` takes the page object, not a path string: the heading, the path and the “other pages”
footer all come from that one entry, so a page cannot link to itself or name the wrong address.
`legalHead()` gives each page its own title, description, canonical and Open Graph tags.

The details the pages state come from the code and must keep matching it: the operator's postal
address and `hi@bremlo.uk` live in `legal.ts`; the submission retention window, the four-open
allowance, the 64-bit daily hash and its retention for the UTC day, the two-minute search-limit
hash, the shelf key and the absence of reader cookies are all facts of `submission.server.ts`,
`clicks.server.ts`, `search.server.ts`, `client-id.server.ts` and `shelf.ts`. Changing one of those
means editing the policy in the same change.

The sheet in the archive closes as a policy is followed, and every legal page carries a
**← Back to the archive** chip above its heading.

---

## Privacy by design

| Surface      | What it does                                                                               |
| ------------ | ------------------------------------------------------------------------------------------ |
| Fonts        | Self-hosted (`allo-font`); no Google Fonts, no font CDN                                    |
| Scripts      | None from a third party; no pixels, no embeds, no players                                  |
| Cookies      | None for readers; `tf_admin` exists only for the publisher's session                       |
| Analytics    | None; interaction counts are unstructured log lines without a reader id                    |
| Trending     | Daily counts in D1, keyed by a 64-bit daily hash that is deleted with the day              |
| Search limit | 30 searches a minute per address, counted under a two-minute hash in KV, never the address |
| Shelf        | `localStorage` only; leaves the device only in a link the reader copies                    |
| Media        | jsDelivr sees the request, as any delivery network does — stated in `/privacy`             |
| Submissions  | The Worker forwards the link, not the reader's connection data; a fixed retention window   |

The full text, section by section, is `/privacy`. The prose version of the same facts is
`/grounding`, which is also the page linked from the JSON-LD.

---

## Environment and bindings

| Variable                | Needed       | Meaning                                                                     |
| ----------------------- | ------------ | --------------------------------------------------------------------------- |
| `NOTION_API_KEY`        | yes          | Secret of a Notion internal integration, shared with the database           |
| `NOTION_DATA_SOURCE_ID` | no           | The data source to read; a database id is resolved to its first data source |
| `GITHUB_TOKEN`          | for `/admin` | Repository token with `contents:write`, commits the downloaded media        |
| `GITHUB_CLIENT_ID`      | for `/admin` | GitHub OAuth app id                                                         |
| `GITHUB_CLIENT_SECRET`  | for `/admin` | The same app's secret; also signs the admin session cookie                  |

Bindings, from `wrangler.toml`:

| Binding       | Type         | Used for                                                                          |
| ------------- | ------------ | --------------------------------------------------------------------------------- |
| `ARCHIVE_KV`  | KV namespace | The `archive:v1` cache, search-limit counters, submission status records          |
| `TRENDING_DB` | D1 database  | Today's Trending counts and client handles; without it, counts stay in memory     |
| `IMAGES`      | Images       | Optional, Workers only; Pages does not accept the key and uses `cf.image` instead |

Trending counts live in a D1 database. `wrangler.toml` already carries the project's
`[[d1_databases]]` binding (`TRENDING_DB`), and the tables are created on first use, so there is
no migration step. To use a database of your own (a fork, or another Cloudflare account), create
it once:

```sh
bunx wrangler d1 create tweetfolio-trending
```

Then put the printed `database_id` into the block at the bottom of `wrangler.toml`:

```toml
[[d1_databases]]
binding = "TRENDING_DB"
database_name = "tweetfolio-trending"
database_id = "<database_id>"
```

Run the command in a normal terminal on your own computer. The first time, Wrangler opens the
browser and waits for the login callback on `localhost:8976`. If the browser ends on an error such
as "localhost refused to connect", the command is running somewhere other than this computer (a
cloud or chat terminal, a container, WSL) or the terminal was closed. In that case log in without
that callback first:

```sh
bunx wrangler login --device   # open the printed link and enter the shown code
bunx wrangler d1 create tweetfolio-trending
```

Alternatively, create the database on the [Cloudflare D1 page](https://dash.cloudflare.com/?to=/:account/workers/d1)
(**Create**) and copy its Database ID from the database's page into `wrangler.toml`. No terminal
login is needed for that. With a GitHub-connected Pages project, the push itself redeploys; only
`wrangler pages deploy` needs the login.

Then rebuild and redeploy (`bun run build`, then deploy) — the build bakes `wrangler.toml` into the
Worker's generated config, so editing the file alone is not enough. Until the binding exists,
Trending keeps working from each instance's memory as before.

Without `NOTION_API_KEY` the site says it is not connected and shows one sample entry instead of an
empty page. Local development keeps the values in an untracked `.env`.

Secrets never live in a committed file:

```sh
bunx wrangler pages secret put NOTION_API_KEY --project-name tweetfolio
bunx wrangler pages secret put GITHUB_CLIENT_SECRET --project-name tweetfolio
bunx wrangler pages secret put GITHUB_TOKEN --project-name tweetfolio
```

---

## Development

Needs [Bun](https://bun.sh).

```sh
bun install
bun run dev        # http://localhost:5173 — pass --port to change it
```

| Script          | What it does                      |
| --------------- | --------------------------------- |
| `bun run dev`   | Vite dev server with SSR          |
| `bun run build` | Client + Pages Worker into `dist` |

| `bun run test` | Vitest, once |
| `bun run test:watch` | Vitest, watching |
| `bun run lint` | ESLint |
| `bun run format` | Prettier over the repository |
| `bun run sponsors:cards` | Snapshots each sponsor's `og:image` into `public/sponsors` |
| `bun run backfill:small` | Adds missing 1200px copies to older posts (needs Notion and GitHub keys) |
| `bun run announce` | Drafts the X announcement for a published batch, tagging its six biggest authors |

---

## Testing

`bunx vitest run` covers the parts that fail silently: file-route names (`routes.test.ts`), filters
and search, media paths, preview records, the archive cache, the sponsor card parser, the crawl files
and the submission endpoint. There are no browser tests; the UI is checked by running it.

Type checking is `bunx tsc --noEmit` — the `build` script does not run it.

---

## Deployment

`bun run build` produces a Pages-ready project in `dist`: the server as `dist/_worker.js` and the
static files beside it. `wrangler.toml` names that directory, pins the compatibility date and flags
(`nodejs_compat`), and declares the bindings.

```sh
bun run build
bunx wrangler pages dev dist   # the same Worker locally, http://localhost:8788
bunx wrangler pages deploy     # uploads dist with wrangler.toml's project settings
```

Or connect the repository in the Pages dashboard: build command `bun run build`, output directory
`dist`. While `wrangler.toml` owns the project, its `[vars]` table is where the non-secret variables
live; the dashboard will point you back to it.

---

## Project map

```
src/
  routes/          file-based routes: pages and handlers
  components/      UI, including the shared legal-page shell
  lib/
    *.server.ts    server-only: Notion, media, GitHub commits, KV, auth, clicks, events
    legal.ts       the legal page list, operator details, page heads
    filters.ts     search, sorting, snippet highlighting
    shelf.ts       the reader's local shelf
    sponsors.ts    paid placements and their card manifest
  assets/          signature, portraits
public/            favicon, sponsor cards, project tiles
server/            Cloudflare bindings plugin for the Nitro entry
scripts/           one-off scripts (sponsor cards, small-copy backfill)
```

---

## Gotchas that cost a deploy

- **Never compress a response.** Hosting compresses at the edge; a gzipped body is encoded twice and
  renders garbled.
- **Never set `ssr.external` or `resolve.external`.** The Worker has no runtime module resolution and
  the build fails.
- **`package.json` sets `sideEffects: false`.** The Cloudflare bindings plugin therefore writes to
  `globalThis` instead of calling into the app — an inlined call would be tree-shaken away.
- **The Pages entry hands env to the request, not the app.** `src/lib/bindings.server.ts` reads the
  globals the plugin copies before any handler runs.
- **The repository must stay public** for jsDelivr to serve `media/`, and a file over 20 MB is
  refused rather than half-published.
- **A dot in a route file name is a path separator.** Escape it in brackets: `submit[.]api.ts`.
- **The legal pages and the privacy policy describe this code.** If a retention period, a cookie or a
  third party changes, the policy changes in the same commit.

---

## License

All rights reserved. The source is published so the site can be checked, not reused: read and
verify it, and nothing more. [LICENSE](LICENSE) states the exact terms — no use, copying,
modification, redistribution or deployment, and no training data.

The posts and media in the archive belong to their authors, not to this repository — see
[`/copyright`](src/routes/copyright.tsx) and [`/takedown`](src/routes/takedown.tsx). Third-party
dependencies keep their own licences.

[![Buy me AI tokens](https://buymeatokens.com/api/badge/benjamin?theme=light)](https://buymeatokens.com/benjamin?ref=badge)
