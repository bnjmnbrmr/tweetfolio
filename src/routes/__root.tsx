import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { type ReactNode } from "react";

import appCss from "../styles.css?url";
import alloWoff from "allo-font/fonts/webfonts/AlloVariableFriendly.woff2?url";
import { BootLoader } from "@/components/boot-loader";
import { ASSET_RELOAD_SCRIPT } from "@/lib/asset-reload";
import { SITE_DESCRIPTION, SITE_JSON_LD, SITE_NAME } from "@/lib/seo";
import { agentSearchMeta } from "@/lib/site-search";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        {/* The way back is a button, and a button has no address: an agent that asked for
            markdown gets the sentence and the status, not a control it cannot press. */}
        <div className="mt-6" data-markdown="skip">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        {/* Reloading a page that failed is a browser action, and the way home is a button
            beside it: an agent reading markdown gets the sentence, not the controls. */}
        <div className="mt-6 flex flex-wrap justify-center gap-2" data-markdown="skip">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: SITE_NAME },
      { name: "description", content: SITE_DESCRIPTION },
      { name: "theme-color", content: "#161616" },
      { property: "og:title", content: SITE_NAME },
      { property: "og:description", content: SITE_DESCRIPTION },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      /* The site's search, on every page: an agent that lands anywhere is told it can ask
         instead of walking the rest. The markdown answer states the same four entries in its
         front-matter, because an agent reading markdown never sees this head. */
      ...agentSearchMeta(),
    ],
    scripts: [
      /* First: it has to be listening before the scripts it watches are parsed, because a script
         that fails to load never runs to report itself. */
      { children: ASSET_RELOAD_SCRIPT },
      /* Inline, so the site's name, one-line description and author are in the served HTML
         rather than in something a crawler has to execute to see. */
      {
        type: "application/ld+json",
        children: JSON.stringify(SITE_JSON_LD),
      },
    ],
    links: [
      /* First, so the face starts downloading before the blocking stylesheet is parsed. */
      {
        rel: "preload",
        href: alloWoff,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      /* The white mark is the default because the site is dark only; the dark mark follows a
         light browser tab strip, where a white mark would disappear. */
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon", sizes: "any" },
      {
        rel: "icon",
        href: "/favicon-dark.svg",
        type: "image/svg+xml",
        media: "(prefers-color-scheme: light)",
      },
      {
        rel: "icon",
        href: "/favicon-white.svg",
        type: "image/svg+xml",
        media: "(prefers-color-scheme: dark)",
      },
      {
        rel: "icon",
        href: "/favicon-dark.png",
        type: "image/png",
        sizes: "64x64",
        media: "(prefers-color-scheme: light)",
      },
      {
        rel: "icon",
        href: "/favicon-white.png",
        type: "image/png",
        sizes: "64x64",
        media: "(prefers-color-scheme: dark)",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        {/* Above the page from the first paint, in the server's HTML, so a fresh visit sees
            the bird fill while the scripts and fonts arrive. */}
        <BootLoader />
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
    </QueryClientProvider>
  );
}
