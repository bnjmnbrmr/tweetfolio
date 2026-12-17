import { createFileRoute } from "@tanstack/react-router";

import {
  ADMIN_LOGIN,
  authorizeUrl,
  cookieValue,
  exchangeCode,
  githubLogin,
  issueSession,
  sessionCookie,
  verifySession,
} from "@/lib/admin-auth.server";

/**
 * A redirect with mutable headers. `Response.redirect` locks them, and the server entry adds
 * `Vary: Accept` to every answer; on a locked head that write threw and turned the OAuth hop
 * into the generic error page.
 */
function redirect(location: string, headers: Record<string, string> = {}): Response {
  return new Response(null, { status: 302, headers: { location, ...headers } });
}

/**
 * The OAuth round-trip: `/admin/auth` starts it, and the callback lands on the same address, so
 * the only URL to register with GitHub is this one. Anything that is not the owner's login is
 * refused here, before a session exists.
 */
export const Route = createFileRoute("/admin/auth")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const redirectUri = `${url.origin}/admin/auth`;
        const code = url.searchParams.get("code");

        if (!code) {
          const clientId = process.env["GITHUB_CLIENT_ID"];
          if (!clientId) return new Response("GITHUB_CLIENT_ID is not set", { status: 500 });
          // Already signed in: a fresh round-trip would only ask GitHub again.
          const existing = cookieValue(request.headers.get("cookie"));
          if (existing && (await verifySession(existing))) return redirect(`${url.origin}/admin`);
          return redirect(authorizeUrl(clientId, redirectUri));
        }

        try {
          const token = await exchangeCode(code, redirectUri);
          const login = await githubLogin(token);
          if (login !== ADMIN_LOGIN) {
            return redirect(`${url.origin}/admin?error=not-allowed`);
          }
          const session = await issueSession();
          return redirect(`${url.origin}/admin`, { "set-cookie": sessionCookie(session) });
        } catch (error) {
          console.error("admin auth:", error);
          return redirect(`${url.origin}/admin?error=sign-in-failed`);
        }
      },
    },
  },
});
