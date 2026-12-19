import { createFileRoute } from "@tanstack/react-router";

import { cookieValue, sessionCookie, verifySession } from "@/lib/admin-auth.server";
import {
  EntryNotFound,
  removeEntry,
  removeLeftovers,
  scanEntry,
  scanLeftovers,
} from "@/lib/cleanup.server";
import { fillPostText, scanPostTexts } from "@/lib/post-texts.server";
import { statusId } from "@/lib/tweet-link";
import { addOption, dataSource, publish } from "@/lib/publish.server";
import { fillSmallCopies, scanSmallCopies } from "@/lib/small-copies.server";

/**
 * The admin page's only door: it says whether the visitor is signed in, publishes one pasted
 * link, and works through the rows that have no card yet. Every answer is JSON, and every write
 * needs a signed session — the page itself holds no authority.
 *
 * A POST must come from this origin: the session cookie is SameSite=Lax, and this check means a
 * form on someone else's page cannot publish into the archive either.
 */
export const Route = createFileRoute("/admin/api")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const signedIn = await verifySession(cookieValue(request.headers.get("cookie")));
        const headers = { "cache-control": "no-store" };
        if (!signedIn) return Response.json({ signedIn }, { headers });
        /* The form offers the categories and tags the data source actually has, so the page never
         * invents an option Notion would refuse. A schema that cannot be read leaves the form
         * without them rather than without a form. */
        try {
          const source = await dataSource();
          return Response.json(
            {
              signedIn,
              categories: source.options.categories,
              tags: source.options.tags,
              // A column with no options yet still gets its "+ new" control.
              hasCategory: Boolean(source.category),
              hasTags: Boolean(source.tags),
            },
            { headers },
          );
        } catch (error) {
          return Response.json(
            {
              signedIn,
              categories: [],
              tags: [],
              hasCategory: false,
              hasTags: false,
              optionsError: error instanceof Error ? error.message : String(error),
            },
            { headers },
          );
        }
      },

      POST: async ({ request }) => {
        const url = new URL(request.url);
        const origin = request.headers.get("origin");
        if (origin && origin !== url.origin) {
          return Response.json({ error: "Cross-origin request refused." }, { status: 403 });
        }
        if (!(await verifySession(cookieValue(request.headers.get("cookie"))))) {
          return Response.json({ error: "Not signed in." }, { status: 401 });
        }

        let body: {
          action?: string;
          link?: string;
          category?: unknown;
          tags?: unknown;
          kind?: unknown;
          name?: unknown;
          id?: unknown;
          pageId?: unknown;
        };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return Response.json({ error: "Expected JSON." }, { status: 400 });
        }

        try {
          if (body.action === "add") {
            if (!body.link) return Response.json({ error: "Paste a post link." }, { status: 400 });
            const category =
              typeof body.category === "string" && body.category.trim()
                ? body.category.trim()
                : undefined;
            const tags = Array.isArray(body.tags)
              ? body.tags.filter((tag): tag is string => typeof tag === "string").slice(0, 20)
              : undefined;
            return Response.json(
              { published: await publish(body.link, { category, tags }) },
              { headers: { "cache-control": "no-store" } },
            );
          }

          // Two steps on purpose: the scan only reads, and the delete re-scans before it removes
          // anything, so the list a person confirmed is the list that goes.
          if (body.action === "leftovers") {
            return Response.json(
              { cleanup: await scanLeftovers() },
              { headers: { "cache-control": "no-store" } },
            );
          }

          if (body.action === "cleanup") {
            return Response.json(
              { cleanup: await removeLeftovers() },
              { headers: { "cache-control": "no-store" } },
            );
          }

          // Small copies for older posts: the scan only reads Notion; the run handles one post per
          // request, so the page can show progress and each request stays under the host's limits.
          if (body.action === "small-scan") {
            return Response.json(
              { small: await scanSmallCopies() },
              { headers: { "cache-control": "no-store" } },
            );
          }

          if (body.action === "small-run") {
            if (
              typeof body.id !== "string" ||
              !/^\d{1,25}$/.test(body.id) ||
              typeof body.pageId !== "string" ||
              body.pageId === ""
            ) {
              return Response.json(
                { error: "Say which post row to fill." },
                { status: 400, headers: { "cache-control": "no-store" } },
              );
            }
            return Response.json(
              { small: await fillSmallCopies({ id: body.id, pageId: body.pageId }) },
              { headers: { "cache-control": "no-store" } },
            );
          }

          // Real post texts for rows that only carry their author's @handle as the title: the
          // scan only reads Notion; the run handles one post per request so the page can show
          // progress and each request stays under the host's limits.
          if (body.action === "text-scan") {
            return Response.json(
              { texts: await scanPostTexts() },
              { headers: { "cache-control": "no-store" } },
            );
          }

          if (body.action === "text-run") {
            if (
              typeof body.id !== "string" ||
              !/^\d{1,25}$/.test(body.id) ||
              typeof body.pageId !== "string" ||
              body.pageId === ""
            ) {
              return Response.json(
                { error: "Say which post row to fill." },
                { status: 400, headers: { "cache-control": "no-store" } },
              );
            }
            return Response.json(
              { texts: await fillPostText({ id: body.id, pageId: body.pageId }) },
              { headers: { "cache-control": "no-store" } },
            );
          }

          // One entry by its link, in the same two steps: what the scan finds, then what the
          // delete removes, re-read from Notion rather than trusted from the page.
          if (body.action === "entry" || body.action === "delete-entry") {
            if (!body.link) return Response.json({ error: "Paste a post link." }, { status: 400 });
            if (!statusId(body.link)) {
              return Response.json({ error: "Paste a post link or a post id." }, { status: 400 });
            }
            const headers = { "cache-control": "no-store" };
            if (body.action === "entry") {
              const entry = await scanEntry(body.link);
              if (!entry) {
                return Response.json(
                  { error: "That link matches no Notion entry and no media folder." },
                  { status: 404, headers },
                );
              }
              return Response.json({ entry }, { headers });
            }
            try {
              return Response.json({ entry: await removeEntry(body.link) }, { headers });
            } catch (error) {
              // A link that matched nothing is a missing resource, not a failed request.
              if (error instanceof EntryNotFound) {
                return Response.json({ error: error.message }, { status: 404, headers });
              }
              throw error;
            }
          }

          // Adding a category or tag writes the data source schema, so the next publish can use
          // it — the same authority the publish itself needs, and nothing more.
          if (body.action === "option") {
            const kind = body.kind === "category" || body.kind === "tag" ? body.kind : null;
            if (!kind) {
              return Response.json(
                { error: "Say whether it is a category or a tag." },
                { status: 400 },
              );
            }
            if (typeof body.name !== "string") {
              return Response.json({ error: "Give the new option a name." }, { status: 400 });
            }
            return Response.json(await addOption(kind, body.name), {
              headers: { "cache-control": "no-store" },
            });
          }

          if (body.action === "logout") {
            return Response.json(
              { signedIn: false },
              {
                headers: { "set-cookie": sessionCookie(null), "cache-control": "no-store" },
              },
            );
          }

          return Response.json({ error: "Unknown action." }, { status: 400 });
        } catch (error) {
          console.error("admin api:", error);
          const message = error instanceof Error ? error.message : String(error);
          return Response.json({ error: message }, { status: 500 });
        }
      },
    },
  },
});
