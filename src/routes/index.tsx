import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Flame } from "lucide-react";
import { Img, Video } from "@/components/media";
import { AuthorLabel } from "@/components/author-label";
import { AdLabel } from "@/components/ad-label";
import { PostCursorHint } from "@/components/post-cursor";
import { usePostHint, type PostHint } from "@/hooks/use-post-hint";
import { Fan } from "@/components/fan";
import {
  BehanceIcon,
  GithubIcon,
  LinkedinIcon,
  StudentaMark,
  TweetfolioMark,
  XIcon,
} from "@/components/brand-icons";
import { LEGAL_PAGES } from "@/lib/legal";
import { SEARCH_DOC_PATH } from "@/lib/site-search";
import { sponsorCard, sponsorHref, sponsors, type Sponsor } from "@/lib/sponsors";
import { parseShelf, readShelf, shelfParam, toggleShelfId, writeShelf } from "@/lib/shelf";
import {
  ArrowUpRightIcon,
  DiceIcon,
  GlobeIcon,
  GridIcon,
  HeartIcon,
  ListIcon,
  SearchIcon,
  SortIcon,
} from "@/components/icons";
import { readVisit, sinceLabel, unseen, writeVisit } from "@/lib/last-visit";
import { recordPostClick } from "@/lib/tweets.functions";
import { tweetsQuery } from "@/lib/tweets.queries";
import type { Tweet, TweetsResult } from "@/lib/tweets.server";
import { track } from "@/lib/analytics";
import {
  cleanAuthor,
  cleanSearch,
  highlightSnippet,
  isPostLink,
  matchesAuthor,
  orderPosts,
  parseSearch,
  scorePost,
  SORT_OPTIONS,
  type Search,
  type SnippetPart,
  type Sort,
  type View,
} from "@/lib/filters";
import { placePreview, type Placement } from "@/lib/preview";
import type { PreviewMedia } from "@/lib/preview-record";
import { canAutoplayClip, shouldAutoplayClip } from "@/lib/video-autoplay";
import {
  CARD_IMAGE_SIZES,
  PEEK_IMAGE_SIZES,
  PREVIEW_IMAGE_SIZES,
  THUMB_IMAGE_SIZES,
  photoSrcSet,
} from "@/lib/responsive";
import { pickRoll } from "@/lib/roll";
import { smoothScrollTo } from "@/lib/smooth-scroll";
import { SITE_AUTHOR, SITE_DESCRIPTION, SITE_NAME, SITE_URL, socialMeta } from "@/lib/seo";
import signatureArt from "@/assets/signature.svg?raw";

/* The markup object, not a fresh one per render: React re-applies innerHTML when the object
 * changes, which restarts the signature's draw-in every time the note re-renders (and it
 * re-renders on every pointer move). */
const SIGNATURE_HTML = { __html: signatureArt };
import { Carousel } from "@/components/carousel";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** The page's head, built from the archive it shows so the freshness is the copy's own. */
function headFor(archive: TweetsResult | undefined) {
  return {
    meta: [
      { title: `${SITE_NAME} — a hand-picked archive of beautiful design posts` },
      { name: "description", content: SITE_DESCRIPTION },
      { property: "og:title", content: SITE_NAME },
      { property: "og:description", content: SITE_DESCRIPTION },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:type", content: "website" },
      /* The address this page is published at, spelled out. The wall's filters and searches live
         in the query string, so the canonical points at the bare root: one page, one address, no
         matter which filter a crawler happened to follow. */
      { property: "og:url", content: `${SITE_URL}/` },
      ...socialMeta(),
      { name: "author", content: SITE_AUTHOR },
    ],
    links: [{ rel: "canonical", href: `${SITE_URL}/` }],
    /* The archive's own freshness, in the document rather than only in a header nobody reads:
       an answer engine that quotes a card should be able to say how current the wall was. The
       date is the copy's read time, not the visit's — a page that has not refreshed says so. */
    scripts: [
      {
        type: "application/ld+json" as const,
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: `${SITE_NAME} — the archive`,
          url: `${SITE_URL}/`,
          description: SITE_DESCRIPTION,
          inLanguage: "en",
          ...(archive?.asOf ? { dateModified: archive.asOf } : {}),
        }),
      },
    ],
  };
}

export const Route = createFileRoute("/")({
  validateSearch: (raw: Record<string, unknown>): Search => parseSearch(raw),
  head: ({ loaderData }) =>
    /* The loader hands the head the archive itself; the route's head context is not generic, so
     * the type is stated here rather than inferred from it. */
    headFor(loaderData as TweetsResult | undefined),
  loader: ({ context }) => context.queryClient.ensureQueryData(tweetsQuery),
  component: Index,
  errorComponent: () => (
    <p className="p-10 text-center text-muted-foreground">Couldn't load the archive.</p>
  ),
  notFoundComponent: () => <p className="p-10 text-center">Not found</p>,
});

function fmt(d: string | null) {
  if (!d) return "";
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "2-digit" });
}

/** When the saved copy was read, in the reader's terms: the notice says how stale "last saved" is. */
function savedAt(value: string | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.toLocaleString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  })} UTC`;
}

function SponsorRow({ s }: { s: Sponsor }) {
  return (
    <a
      href={sponsorHref(s, "intro")}
      target="_blank"
      rel="noreferrer"
      onClick={() => track("sponsor_click", { name: s.name, slot: "intro" })}
      className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 transition hover:bg-card/70"
    >
      <Img src={s.icon} alt="" width={28} height={28} className="h-7 w-7 shrink-0 rounded-md" />
      <span className="min-w-0 truncate">
        <span className="text-foreground link-ink">{s.name}</span>: {s.tagline}
      </span>
      <AdLabel className="ml-auto" />
      <ArrowUpRightIcon className="opacity-60" />
    </a>
  );
}

/* The frame the sponsor's preview card fills, whatever shape its og:image came in. One fixed
 * shape keeps the column from shifting while the picture loads and keeps the specimen in the
 * sponsor sheet the same size as the card on the wall. */
const SPONSOR_FRAME = "aspect-[1200/630]";

/* The ad in the wall wears the same clothes as a post: a rounded picture on top, the name and
 * one line of text beneath it. What sets it apart is the sponsor's own preview card, which is
 * bright against the dark wall, and the Ad label on the picture. No second accent colour and no
 * button of its own: the whole tile is the link, the way a post card is. */
function SponsorCard({ s }: { s: Sponsor }) {
  const card = sponsorCard(s);
  return (
    <a
      href={sponsorHref(s, "grid")}
      target="_blank"
      rel="noreferrer"
      onClick={() => track("sponsor_click", { name: s.name, slot: "grid" })}
      data-markdown="skip"
      className="group mb-5 block break-inside-avoid"
    >
      <div
        className={`relative ${SPONSOR_FRAME} overflow-hidden rounded-2xl bg-card ring-1 ring-border transition group-hover:ring-foreground/25`}
      >
        {card ? (
          <Img
            src={card.src}
            alt=""
            width={1200}
            height={630}
            loading="lazy"
            className="block h-full w-full object-cover"
          />
        ) : (
          /* No preview card yet: the mark sits on the site's own ground, the way the fan draws
           * a sponsor without a snapshot. */
          <div className="flex h-full w-full items-center justify-center bg-muted">
            <Img src={s.icon} alt="" width={96} height={96} className="size-24 rounded-3xl" />
          </div>
        )}
        <AdLabel onImage corner="right" />
      </div>
      <div className="mt-3 flex items-start gap-2 px-1">
        <div className="min-w-0 flex-1">
          <p className="text-lg text-foreground link-ink">{s.name}</p>
          <p className="mt-0.5 text-[12px] leading-snug">{s.tagline}</p>
        </div>
        <ArrowUpRightIcon className="mt-1 shrink-0 opacity-60" />
      </div>
    </a>
  );
}

/**
 * The clip the list hover plays. The element stays mounted for as long as the list view does, so a
 * second pass over the row starts from what it has already read instead of fetching the file
 * again — a fresh element has no buffer and would begin on the poster every time.
 *
 * Playback is driven rather than automatic: a preview that is put away pauses its clip, and the
 * next appearance starts it over from the beginning.
 */
function PreviewClip({ media, playing }: { media: PreviewMedia; playing: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // A web view that forbids inline playback would throw the clip full-screen; stay on the
    // poster there instead.
    if (!playing || !canAutoplayClip()) {
      el.pause();
      return;
    }
    // Each pass starts at the beginning, on the bytes already in hand.
    el.currentTime = 0;
    void el.play().catch(() => {});
  }, [playing, media.src]);

  return (
    /* The clip runs in the preview, not its poster: a still frame of a motion piece is the one
     * thing this hover was asked to show and cannot. Muted, like the wall's cards, so the browser
     * lets it start on its own. */
    <Video
      ref={ref}
      src={media.src}
      poster={media.poster ?? undefined}
      muted
      loop
      playsInline
      preload="metadata"
      className="block h-full w-full object-cover"
    />
  );
}

/**
 * The list view's pointer preview. It is fixed-positioned and tracks the cursor,
 * flipping to the other side of the pointer near the right or bottom edge, and
 * gets no pointer events so it can never sit between the reader and the row.
 *
 * It is the picture and nothing else — no card, no caption — so a row can be scanned by
 * the design inside it. A post with several pictures turns through them on the same timing
 * and progress lines as its card on the wall, so the hover is the grid view brought to the
 * row instead of a second, smaller picture.
 */
function ListPreview({
  tweet,
  x,
  y,
  active,
}: {
  tweet: Tweet;
  x: number;
  y: number;
  /** The pointer is on this row. An inactive preview stays put but is not drawn. */
  active: boolean;
}) {
  const media = tweet.media;
  /* A clip is not drawn here: ListClip owns the one clip element this view keeps, so the pointer
   * and a phone's tap share it instead of each reading the file from the top again. */
  if (!media || media.type === "video") return null;
  const { left, top, width, height, visible } = placePreview({
    x,
    y,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    media,
  });
  const shown = active && visible;

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-40 overflow-hidden rounded-xl"
      style={{ left, top, width, height, visibility: shown ? "visible" : "hidden" }}
    >
      {/* Pictures only exist while the pointer is on the row: a hidden carousel would keep turning
       * its timer with nothing to show for it, and come back on a later picture. */}
      {shown ? (
        tweet.items.length > 1 ? (
          <Carousel items={tweet.items} alt="" autoStart eager sizes={PREVIEW_IMAGE_SIZES} />
        ) : (
          <Img
            src={media.src}
            srcSet={photoSrcSet(media)}
            sizes={PREVIEW_IMAGE_SIZES}
            alt=""
            className="block h-full w-full object-cover"
          />
        )
      ) : null}
    </div>
  );
}

/**
 * False for the first painted frame, true after: the one frame an opacity transition needs to
 * exist. A fresh element cannot fade in from an opacity it never had, so whatever fades mounts
 * transparent and is switched on one paint later; going inactive drops it at once, which is what
 * lets the same element fade out again.
 */
function usePaintedIn(active: boolean) {
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    if (!active) {
      setPainted(false);
      return;
    }
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setPainted(true));
    });
    return () => {
      cancelAnimationFrame(first);
      if (second) cancelAnimationFrame(second);
    };
  }, [active]);
  return painted;
}

/**
 * The one clip element the list view keeps, for the pointer's preview and the phone's tap alike.
 *
 * A fresh <video> has nothing buffered, so it starts on the poster and reads the file from the
 * first byte: that is what made a second hover — and every peek, which built an element of its
 * own — begin again. Both surfaces therefore draw this element, mounted for as long as the list
 * view is, and only its box moves: beside the pointer on a desktop, centred on a phone's tap.
 * Closing the peek leaves the element in place, paused and hidden, so the next tap plays from
 * the bytes already in hand.
 *
 * Pictures are not kept this way: they are cheap to rebuild, and a mounted carousel would keep
 * turning out of sight.
 */
function ListClip({
  preview,
  peek,
  peekLink,
  closing,
}: {
  /** The pointer's post, kept after the pointer leaves the row so its clip survives. */
  preview: { tweet: Tweet; x: number; y: number; active: boolean } | null;
  /** The row a phone has tapped. Takes precedence: the two never share a screen. */
  peek: Tweet | null;
  /** The link that peek drew, so the clip can be laid on the box it actually got. */
  peekLink: React.RefObject<HTMLAnchorElement | null>;
  /** The peek is fading out; the clip fades with it. */
  closing: boolean;
}) {
  /* The clip that was last in play, kept after its row is left — that is the whole point. */
  const [kept, setKept] = useState<PreviewMedia | null>(null);
  /* The peek's own box, read off the element instead of worked out again here: its CSS centres the
   * link and sizes it from the picture, and a second copy of that arithmetic would drift the day
   * the markup changes — and would not follow a rotation. */
  const [peekBox, setPeekBox] = useState<Placement | null>(null);
  const media = (peek ?? preview?.tweet)?.media ?? null;
  useEffect(() => {
    if (media?.type !== "video") return;
    setKept((prev) => (prev?.src === media.src ? prev : media));
  }, [media]);

  useEffect(() => {
    const el = peekLink.current;
    if (!peek || !el) {
      setPeekBox(null);
      return;
    }
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setPeekBox((prev) =>
        prev &&
        prev.left === rect.left &&
        prev.top === rect.top &&
        prev.width === rect.width &&
        prev.height === rect.height
          ? prev
          : {
              left: rect.left,
              top: rect.top,
              width: rect.width,
              height: rect.height,
              visible: true,
            },
      );
    };
    measure();
    /* The link's own size catches a resize that squeezes it; the window catches the rest, because
     * the peek centres whatever it draws, so a shorter viewport moves the box without resizing it. */
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [peek, peekLink]);

  /* The element needs a box even while it is hidden: it is the same element either way, and only
   * its corner of the screen changes between the two surfaces. */
  const box = peek
    ? peekBox
    : preview && kept
      ? placePreview({
          x: preview.x,
          y: preview.y,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          media: kept,
        })
      : null;
  /* Only once the clip in hand is the one this post carries: on the frame a peek opens on a
   * different post, the new source is still a render behind, and the old box would show. */
  const shown =
    kept !== null &&
    media?.type === "video" &&
    media.src === kept.src &&
    (peek ? peekBox !== null : Boolean(preview?.active && box?.visible));
  /* The clip fades with the rest of the peek, and keeps playing while it goes; the poster is
   * never involved, because this element is the same one throughout. */
  const painted = usePaintedIn(shown && !closing);

  if (!kept) return null;

  /* Only the peek fades; the pointer's preview comes and goes as sharply as it always did, so
   * moving along the rows does not leave a trail of half-lit clips. */
  return (
    <div
      aria-hidden
      className={`pointer-events-none fixed z-40 overflow-hidden rounded-xl ${peek ? PEEK_FADE : ""}`}
      style={{
        left: box?.left ?? 0,
        top: box?.top ?? 0,
        width: box?.width ?? 0,
        height: box?.height ?? 0,
        opacity: painted ? 1 : 0,
      }}
    >
      <PreviewClip media={kept} playing={shown} />
    </div>
  );
}

/** How long the peek takes to fade in and out. Must match the transition classes below. */
const PEEK_FADE_MS = 300;
/* One decelerating curve for the whole peek: it leaves fast and settles slowly, which reads as the
 * panel arriving rather than appearing. Shared by the backdrop and the clip, so neither outruns
 * the other. */
const PEEK_FADE = "transition-opacity duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]";

/**
 * The list row's first tap on a phone. It puts the row's media in the middle of the screen on
 * its own — one picture, the turning carousel or the clip — so the design can be looked at
 * before the row's link is followed; the media is that link, so the second tap opens the post.
 * A dimmed, blurred backdrop pushes the wall behind it out of focus, so the eye lands on the
 * design that was just opened; tapping it puts the peek away again.
 *
 * Both the backdrop and the visual fade, in and out: the wall behind appearing or vanishing in
 * one frame read as a flicker rather than as a panel opening. The clip is the one part drawn
 * elsewhere (ListClip), and fades itself over the same time.
 */
function ListPeek({
  tweet,
  linkRef,
  closing,
  onClose,
  onOpen,
}: {
  tweet: Tweet;
  /** The link this peek draws; ListClip measures it so the one mounted clip lands on it. */
  linkRef: React.RefObject<HTMLAnchorElement | null>;
  /** The reader has put it away; it stays in the tree until the fade is over. */
  closing: boolean;
  onClose: () => void;
  onOpen: () => void;
}) {
  const shown = usePaintedIn(!closing);

  const media = tweet.media;
  if (!media) return null;
  const ratio = media.width > 0 && media.height > 0 ? media.width / media.height : 4 / 3;

  return (
    <div
      className={`fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm ${PEEK_FADE} ${
        shown ? "opacity-100" : "opacity-0"
      } ${closing ? "pointer-events-none" : ""}`}
      onClick={onClose}
      role="presentation"
    >
      <a
        ref={linkRef}
        href={tweet.url}
        target="_blank"
        rel="noreferrer"
        onClick={onOpen}
        aria-label={
          tweet.authorName ? `Open ${tweet.authorName}'s post on X` : "Open this post on X"
        }
        className="block max-h-full overflow-hidden rounded-xl"
        style={{ width: `min(84vw, calc(70vh * ${ratio}))` }}
      >
        {media.type === "video" ? (
          /* Only the link's box: the clip itself is ListClip's, mounted once for the list view, so
           * this peek neither reads the file again nor starts on the poster. */
          <div
            className="block w-full"
            style={{ aspectRatio: `${media.width} / ${media.height}` }}
          />
        ) : tweet.items.length > 1 ? (
          <Carousel items={tweet.items} alt="" autoStart eager sizes={PEEK_IMAGE_SIZES} />
        ) : (
          <Img
            src={media.src}
            srcSet={photoSrcSet(media)}
            sizes={PEEK_IMAGE_SIZES}
            alt={tweet.text.slice(0, 80)}
            className="block w-full"
            style={{ aspectRatio: `${media.width} / ${media.height}` }}
          />
        )}
      </a>
    </div>
  );
}

/** The pill that lands on the rolled card, so the jump has a name and not just a ring. */
function RollTag({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={`roll-tag pointer-events-none z-10 inline-flex shrink-0 items-center gap-1 rounded-full bg-foreground px-2 py-1 text-[10px] font-semibold uppercase leading-none tracking-[0.08em] text-background shadow-[0_6px_18px_-6px_rgba(0,0,0,0.85)] ${className}`}
    >
      <DiceIcon size={11} />
      <span className={compact ? "hidden sm:inline" : undefined}>Random pick</span>
    </span>
  );
}

function Card({
  t,
  onOpen,
  onAuthor,
  snippet,
  saved,
  onSave,
  trending,
  hint,
  lit = null,
}: {
  t: Tweet;
  onOpen?: () => void;
  /** Shows only this handle's posts; the author is a filter, not just a label. */
  onAuthor: (handle: string) => void;
  snippet?: SnippetPart[];
  saved: boolean;
  onSave: () => void;
  trending: boolean;
  hint: PostHint;
  /** The die picked this card: "target" while the page glides to it, "landed" once it arrives. */
  lit?: "target" | "landed" | null;
}) {
  /* The frame and halo are drawn on the card's own box: the ring sits off the card on the page's
   * ground, so it reads on dark and light pictures alike, and the tag names the pick. */
  const litClass = lit ? `roll-lit${lit === "landed" ? " roll-landed" : ""}` : "";
  // The shelf button sits on the card's own line of text, beside the author, so it never
  // covers the picture a reader came for.
  const save = (
    <SaveButton
      saved={saved}
      label={`${saved ? "Remove" : "Add"} ${t.authorName || "this post"} ${saved ? "from" : "to"} your shelf`}
      onSave={onSave}
    />
  );
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const m = t.media;
  /* The card's address on the page and in the Markdown: a search answer links here, and the
   * browser needs a real id to actually scroll to it. Both come from the post's own id, so a
   * new entry has its anchor the moment it is in the archive. */
  const anchor = `post-${t.id}`;

  /* Muted autoplay while a clip is on screen: touch devices have no hover to start it. A tenth of
   * the card counts as on screen — the first row below the fold is cut in half by it, and a clip
   * that waits for half of itself to arrive is one the reader is already looking at, still. */
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // A clip that would open full-screen in an in-app web view, or that would cost data on a
    // metered or slow connection, stays on its poster.
    if (!shouldAutoplayClip()) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) void el.play().catch(() => {});
          else el.pause();
        }
      },
      { threshold: 0.1 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [m]);

  if (t.degraded) {
    return (
      /* The Markdown anchor a search result links to: the card is what the site has of a post,
       * so that is where an answer sends the reader instead of to X. */
      <div
        id={anchor}
        data-anchor={anchor}
        className={`group relative mb-5 break-inside-avoid ${litClass}`}
      >
        {lit === "landed" ? <RollTag className="absolute -top-3 left-3" /> : null}
        <a
          href={t.url}
          target="_blank"
          rel="noreferrer"
          onClick={onOpen}
          onPointerEnter={(event) => hint.show(event)}
          onPointerMove={(event) => hint.show(event)}
          onPointerLeave={hint.hide}
          className="block"
        >
          <div className="overflow-hidden rounded-2xl bg-card">
            <div className="flex aspect-[4/3] flex-col items-center justify-center gap-1 bg-muted px-4 text-center">
              <span className="text-[11px] uppercase tracking-wider">Preview unavailable</span>
              <span className="flex items-center gap-1 text-[13px] text-foreground link-ink">
                Open on X<ArrowUpRightIcon />
              </span>
            </div>
          </div>
        </a>
        <div className="mt-3 flex items-start gap-2 px-1">
          {t.authorName ? (
            <button
              type="button"
              onClick={() => onAuthor(t.authorHandle)}
              title={`Only posts by ${t.authorName}`}
              className="group/author min-w-0 flex-1 text-left text-lg text-foreground link-ink"
            >
              <AuthorLabel name={t.authorName} handle={t.authorHandle} />
            </button>
          ) : (
            <span className="min-w-0 flex-1" />
          )}
          {trending ? <TrendingTag /> : null}
          {save}
        </div>
      </div>
    );
  }

  return (
    <div
      id={anchor}
      data-anchor={anchor}
      className={`group relative mb-5 break-inside-avoid ${litClass}`}
    >
      {lit === "landed" ? <RollTag className="absolute -top-3 left-3" /> : null}
      <a
        href={t.url}
        target="_blank"
        rel="noreferrer"
        onClick={onOpen}
        onPointerEnter={(event) => hint.show(event)}
        onPointerMove={(event) => hint.show(event)}
        onPointerLeave={hint.hide}
        className="block"
      >
        <div className="overflow-hidden rounded-2xl bg-card">
          <div className="relative overflow-hidden bg-muted">
            {m ? (
              m.type === "video" ? (
                /* The clip trades its poster for the first frame as soon as it can play, and on a
                 * freshly loaded wall that swap reads as a flicker. The same still therefore sits
                 * over the element and fades away once the clip is actually running, so the poster
                 * stays put in the meantime whatever the browser paints underneath. */
                <div className="relative">
                  <Video
                    ref={ref}
                    src={m.src}
                    poster={m.poster ?? undefined}
                    muted
                    loop
                    playsInline
                    preload="none"
                    className="block w-full"
                    style={{ aspectRatio: `${m.width} / ${m.height}` }}
                    onPlaying={() => setPlaying(true)}
                  />
                  {m.poster ? (
                    <img
                      src={m.poster}
                      alt=""
                      aria-hidden
                      className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
                        playing ? "opacity-0" : "opacity-100"
                      }`}
                    />
                  ) : null}
                </div>
              ) : t.items.length > 1 ? (
                /* The frame is sized by the first picture and later ones fill it, so the wall keeps
                 * its rhythm instead of every slide changing the card's height. */
                <Carousel items={t.items} alt={t.text.slice(0, 80)} />
              ) : (
                <Img
                  src={m.src}
                  srcSet={photoSrcSet(m)}
                  sizes={CARD_IMAGE_SIZES}
                  alt={t.text.slice(0, 80)}
                  loading="lazy"
                  className="block w-full"
                  style={{ aspectRatio: `${m.width} / ${m.height}` }}
                />
              )
            ) : null}
          </div>
        </div>
      </a>
      <div className="mt-3 flex items-start gap-2 px-1">
        <div className="min-w-0 flex-1">
          {t.authorName ? (
            <button
              type="button"
              onClick={() => onAuthor(t.authorHandle)}
              title={`Only posts by ${t.authorName}`}
              className="group/author block max-w-full text-left text-lg text-foreground link-ink"
            >
              <AuthorLabel name={t.authorName} handle={t.authorHandle} />
            </button>
          ) : null}
          {snippet?.length ? (
            <a
              href={t.url}
              target="_blank"
              rel="noreferrer"
              onClick={onOpen}
              className="mt-1 block"
            >
              <p className="line-clamp-2 text-[12px] leading-snug">
                {snippet.map((part, index) =>
                  part.match ? (
                    <strong key={index} className="font-semibold text-foreground link-ink">
                      {part.text}
                    </strong>
                  ) : (
                    part.text
                  ),
                )}
              </p>
            </a>
          ) : null}
        </div>
        {trending ? <TrendingTag /> : null}
        {save}
      </div>
    </div>
  );
}

/**
 * A horizontal strip that hides its scrollbar and fades the edge it can still be
 * scrolled towards, so the overflow is discoverable without a visible scrollbar.
 */
function ScrollRow({ children, className = "", ...rest }: React.ComponentProps<"div">) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 2;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };

    // The strip can start out fitting and only overflow once the web font or the
    // filter data lands, which does not resize the element, so measure on all of them.
    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    // Children resize when the web font swaps in; the strip itself does not, so watch both.
    const watchChildren = () => {
      if (!resizeObserver) return;
      resizeObserver.disconnect();
      resizeObserver.observe(el);
      for (const child of Array.from(el.children)) resizeObserver.observe(child);
    };
    const observer = new MutationObserver(() => {
      watchChildren();
      update();
    });

    update();
    watchChildren();
    const frame = requestAnimationFrame(update);
    const timers = [setTimeout(update, 250), setTimeout(update, 1200)];

    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    observer.observe(el, { childList: true, subtree: true, characterData: true });
    if (typeof document.fonts !== "undefined") void document.fonts.ready.then(update);

    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      observer.disconnect();
      resizeObserver?.disconnect();
    };
  }, []);

  const fade =
    edges.left && edges.right
      ? "linear-gradient(to right, transparent, black 16px, black calc(100% - 16px), transparent)"
      : edges.right
        ? "linear-gradient(to right, black calc(100% - 24px), transparent)"
        : edges.left
          ? "linear-gradient(to right, transparent, black 24px)"
          : undefined;

  return (
    <div
      {...rest}
      ref={ref}
      className={`no-scrollbar ${className}`}
      style={fade ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
    >
      {children}
    </div>
  );
}

const SUBMIT_EMAIL = "hi@bremlo.uk";

/** Marks a post a lot of readers opened today. Not a claim that it is hot, only that
 *  people keep opening it — which is why the label says so. It wears the archive's own chip:
 *  the quiet muted block of the filter pills, sized to the shelf button beside it, with a
 *  solid flame in the text colour. The filled glyph is a deliberate exception to the
 *  duotone icon set so the mark reads at a glance without an accent colour. */
function TrendingTag() {
  return (
    <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-muted pr-2.5 pl-2 text-xs leading-none font-bold text-foreground">
      <Flame size={13} fill="currentColor" strokeWidth={1.5} aria-hidden="true" />
      Trending
    </span>
  );
}

/** Puts a post on the reader's shelf, or takes it off. Lives in this browser only. */
function SaveButton({
  saved,
  label,
  onSave,
  className = "",
}: {
  saved: boolean;
  label: string;
  onSave: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={saved}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onSave();
      }}
      className={`grid h-7 w-7 shrink-0 place-items-center rounded-full transition ${
        saved ? "text-foreground" : "text-muted-foreground hover:bg-card/60 hover:text-foreground"
      } ${className}`}
    >
      <HeartIcon size={18} filled={saved} />
    </button>
  );
}

/** Cards rendered before the next batch. A curated archive grows past what one paint should carry. */
const PAGE_SIZE = 24;

/** How many arrivals the strip shows before it stops listing them. */
const MAX_NEW = 12;

/* The profiles and the other things he builds. They live in the note rather than in a nav:
 * one page, one person, and these are the exits that matter. */
const SOCIALS = [
  {
    label: "LinkedIn",
    href: "https://www.linkedin.com/in/benjamin-michael-bremer/",
    Icon: LinkedinIcon,
  },
  { label: "Behance", href: "https://www.behance.net/bremlo", Icon: BehanceIcon },
  { label: "GitHub", href: "https://github.com/thisisbremlo", Icon: GithubIcon },
  { label: "X", href: "https://x.com/bremlo_", Icon: XIcon },
] as const;

/* studenta has no favicon anyone can fetch: its host answers every icon path with a Cloudflare
 * challenge, and the icon services only know a generic globe. A tile with the site's initial
 * beats a globe, and beats a broken image. */
const PROJECTS = [
  { name: "savault.de", href: "https://savault.de", icon: "/projects/savault.png", mark: null },
  {
    name: "studenta.bremlo.uk",
    href: "https://studenta.bremlo.uk/",
    icon: null,
    mark: StudentaMark,
  },
] as const;

/** The hand-off to the owner's inbox. Kept as a value so a failed send can offer the same
 *  mailto, where the link at least leaves the page some way. */
const mailtoFor = (link: string) =>
  `mailto:${SUBMIT_EMAIL}?subject=${encodeURIComponent("tweetfolio submission")}&body=${encodeURIComponent(link.trim())}`;

/**
 * Hands the link to this site's own endpoint, which makes the single call to the webhook.
 *
 * Nothing crosses an origin in the browser here, so there is no CORS to guess about, no opaque
 * answer to trust blind, and no retry that could deliver a submission twice: whatever the server
 * learned is what the reader is told.
 */
async function postSubmission(link: string): Promise<{ status?: string }> {
  const response = await fetch("/submit.api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ link: link.trim() }),
  });
  /* Read the text first: the site answers JSON, but a page from a proxy or an edge is HTML, and
   * parsing that as JSON would replace the real problem with a parse error. */
  const raw = await response.text().catch(() => "");
  let payload: { error?: string; status?: string } = {};
  try {
    payload = JSON.parse(raw) as typeof payload;
  } catch {
    /* not our answer; the message below is the honest one */
  }
  if (!response.ok) {
    throw new Error(
      payload.error ??
        "The submission service is not answering right now, so the link was not accepted.",
    );
  }
  return payload;
}

/** The small pills in the intro — credit, sponsor, submit — share one weight of white and
 *  one hover: a hair of lift and the chip catching a little more light. They carry .pill so
 *  the site's pink link ink, which is for text, leaves their labels alone; card and muted
 *  are the same grey here, so the lift needs foreground alpha. */
const PILL_BASE =
  "pill inline-flex cursor-pointer items-center rounded-md bg-muted text-xs font-bold text-foreground hover:-translate-y-0.5 hover:bg-foreground/12 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden";
const PILL = `${PILL_BASE} gap-1 px-2 py-0.5`;
/* The note's two exits — where else to find him, and what else he builds — wear the button the
 * sheets already use for their actions (Send link, Open email app, Close): filled with the text
 * colour and lettered in the ground's. One shape for every pressable thing inside a sheet, so a
 * row of them reads as places to press rather than as a third language of its own. */
const SHEET_BUTTON =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background transition hover:opacity-90 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden";

/** A link inside running text, where the .link-ink rule (it needs a hovered parent) does not apply. */
/* One sheet, three uses (about, submit, sponsors). Same edges, same padding, same rhythm, so
 * a reader who has opened one already knows how the next one behaves. */
const SHEET =
  "sheet inset-x-0 bottom-0 top-auto grid-cols-[minmax(0,1fr)] h-auto w-full max-w-none translate-x-0 translate-y-0 gap-0 overflow-x-hidden overflow-y-auto rounded-t-2xl rounded-b-none border-0 bg-card px-8 pt-5 pb-[calc(2rem+env(safe-area-inset-bottom))] text-[15px] text-muted-foreground shadow-[var(--shadow-card)] ring-1 ring-border outline-none sm:px-10";

/* Every sheet stops short of the top of the screen, so the page stays visible behind it. The
 * sponsor sheet stops earlier: it is the one that has something to trade for that height. */
const SHEET_TALL = "max-h-[85dvh]";
const SHEET_SPONSOR = "max-h-[80dvh]";

/** The iOS tell: a hairline the width of a handle, so the sheet says it can be pulled down.
 *  The sheets with a title keep 48px below it; the note has no title, so it wants less air. */
function Grabber({ className = "mb-24" }: { className?: string }) {
  return (
    /* It scrolls with the sheet, deliberately. Sticking it to the top left a 4px bar floating over
     * the content, and because only the bar itself is painted, the text scrolling underneath was
     * cut by a line — the grabber looked like a stray rule through a paragraph. Nothing is lost:
     * a drag only starts while the sheet is at its top (useSheetDrag checks `scrollTop`), so the
     * handle is only ever useful where it naturally sits.
     *
     * It keeps the sheet's own top padding above it (20px in every sheet), so the handle never
     * sits against the rounded edge; a call site's `mb-*` decides the air *below* the line. */
    <div className={`-mx-8 px-8 sm:-mx-10 ${className}`}>
      <span
        aria-hidden="true"
        className="mx-auto block h-1 w-[198px] rounded-full bg-foreground/75"
      />
    </div>
  );
}

/**
 * Swiping a sheet down closes it, and a short tug springs back from where the finger left it.
 * The handlers keep the element they started on, which is why one guard covers all three,
 * and a drag only starts at the top of the content, so a sheet that scrolls still scrolls.
 */
function useSheetDrag(onClose: () => void) {
  const drag = useRef<{ el: HTMLDivElement; startY: number; dy: number } | null>(null);

  const end = () => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    current.el.style.transform = "";
    if (current.dy > 96) {
      onClose();
      return;
    }
    current.el.animate(
      [{ transform: `translateY(${current.dy}px)` }, { transform: "translateY(0px)" }],
      { duration: 180, easing: "ease-out" },
    );
  };

  return {
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
      if (event.currentTarget.scrollTop > 0) return;
      /* A press that starts on a link or a control is a click, not a drag. Capturing the pointer
       * here retargets the click to the sheet, so the link would never be followed. */
      if (
        event.target instanceof Element &&
        event.target.closest("a, button, input, textarea, select, label")
      ) {
        return;
      }
      drag.current = { el: event.currentTarget, startY: event.clientY, dy: 0 };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
      const current = drag.current;
      if (!current) return;
      current.dy = Math.max(0, event.clientY - current.startY);
      current.el.style.transform = `translateY(${current.dy}px)`;
    },
    onPointerUp: end,
    onPointerCancel: end,
  };
}

const INLINE_LINK =
  "text-foreground underline decoration-foreground decoration-dotted decoration-[1.5px] underline-offset-[3px] transition-colors hover:text-[color:var(--link-hover)] hover:decoration-current focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden";

function SubmitOverlay({
  open,
  onClose,
  returnFocusTo,
}: {
  open: boolean;
  onClose: () => void;
  returnFocusTo: React.RefObject<HTMLButtonElement | null>;
}) {
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  /* The address of this submission's status page, when the server could make one. */
  const [statusPath, setStatusPath] = useState("");
  /* The service refused the link, so the error is followed by the address that always works. */
  const [emailInstead, setEmailInstead] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const sheetDrag = useSheetDrag(onClose);

  useEffect(() => {
    if (!open) {
      setLink("");
      setError("");
      setSending(false);
      setSent(false);
      setStatusPath("");
      setEmailInstead(false);
    }
  }, [open]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPostLink(link)) {
      setEmailInstead(false);
      setError("That doesn't look like a post link — try https://x.com/name/status/…");
      return;
    }
    setError("");
    setEmailInstead(false);
    setSending(true);
    track("submit_send", { host: new URL(link.trim()).hostname });
    try {
      const reply = await postSubmission(link);
      setStatusPath(reply.status ?? "");
      setSent(true);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The link did not go through.");
      setEmailInstead(true);
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        hideClose
        overlayClassName="bg-background/70 backdrop-blur-sm"
        className={`${SHEET} ${SHEET_TALL}`}
        {...sheetDrag}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusTo.current;
          if (!trigger) return;
          event.preventDefault();
          trigger.focus();
        }}
      >
        <Grabber />
        <div className="mx-auto w-full max-w-[34rem]">
          {sent ? (
            <>
              <DialogTitle className="text-[17px] leading-tight font-semibold text-foreground">
                Thanks — your link is in the queue.
              </DialogTitle>
              <DialogDescription className="mt-2 text-sm leading-relaxed text-muted-foreground">
                It goes on the wall once it has been looked at. If it does not arrive,{" "}
                <a href={mailtoFor(link)} className="text-foreground underline underline-offset-2">
                  email it instead
                </a>{" "}
                to {SUBMIT_EMAIL}.
              </DialogDescription>
              {statusPath ? (
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  <a href={statusPath} className="text-foreground underline underline-offset-2">
                    Check its status
                  </a>{" "}
                  any time in the next 30 days.
                </p>
              ) : null}
              <div className="mt-5 flex justify-end">
                <button
                  onClick={onClose}
                  className="rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background transition hover:opacity-90"
                >
                  Close
                </button>
              </div>
            </>
          ) : (
            <form onSubmit={send} noValidate className="space-y-4">
              <DialogHeader className="space-y-1 text-left">
                <DialogTitle className="text-[17px] leading-tight font-semibold text-foreground">
                  Submit a post
                </DialogTitle>
                <DialogDescription className="text-sm leading-relaxed text-muted-foreground">
                  Paste an X post that belongs in the archive.
                </DialogDescription>
              </DialogHeader>
              {/* The same field as the search bar, because it is the same act: paste, look,
                send. 16px on phones so iOS does not zoom the sheet off-screen. */}
              {/* The search bar's tone inverted: on the page the field sits lighter than the
                ground, inside the sheet it has to sink into it or it disappears. */}
              <label className="flex items-center gap-2 rounded-lg bg-background py-2 pl-3 pr-3">
                <GlobeIcon size={16} className="text-muted-foreground" />
                <input
                  ref={inputRef}
                  value={link}
                  onChange={(e) => {
                    setLink(e.target.value);
                    setError("");
                    setEmailInstead(false);
                  }}
                  type="url"
                  inputMode="url"
                  enterKeyHint="send"
                  placeholder="https://x.com/name/status/…"
                  aria-label="Post link"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full min-w-0 bg-transparent text-base text-foreground outline-hidden placeholder:text-muted-foreground"
                />
              </label>
              {error && (
                <p className="text-xs text-destructive">
                  {error}{" "}
                  {emailInstead ? (
                    <>
                      {"Send it by email to "}
                      <a
                        href={mailtoFor(link)}
                        className="text-foreground underline underline-offset-2"
                      >
                        {SUBMIT_EMAIL}
                      </a>
                      .
                    </>
                  ) : null}
                </p>
              )}
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={sending}
                  className="rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background transition hover:opacity-90 disabled:opacity-60"
                >
                  {sending ? "Sending…" : "Send link"}
                </button>
              </div>
            </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* The three places a sponsor can sit, rebuilt inside the sheet as specimens: the same shapes the
 * page uses, with a grey stand-in wherever a product's mark would be. A reader can see what they
 * are buying before they write the email, which is cheaper than describing it. The specimens sit
 * on the sheet's own ground rather than in a frame — a box drawn around a box says nothing. */
function DemoTile({ size = 28 }: { size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className="grid shrink-0 place-items-center rounded-md bg-foreground/10 text-foreground/45"
    >
      <GridIcon size={Math.round(size * 0.5)} />
    </span>
  );
}

/** The fan, small, in the same 16:9 cards as the one on the page: five tilted pictures, the
 *  middle one the advertiser's. */
function DemoFan() {
  const tiles = [
    { x: -124, y: 16, r: -8, z: 1, w: 78, h: 44 },
    { x: -72, y: 7, r: -4, z: 2, w: 100, h: 56 },
    { x: 0, y: 0, r: 0, z: 3, w: 140, h: 79 },
    { x: 72, y: 7, r: 4, z: 2, w: 100, h: 56 },
    { x: 124, y: 16, r: 8, z: 1, w: 78, h: 44 },
  ];
  return (
    <div aria-hidden="true" className="relative h-[96px] w-full max-w-[340px]">
      {tiles.map((t, i) => (
        <div
          key={i}
          className="absolute top-0 left-1/2 flex flex-col items-center justify-center overflow-hidden rounded-[5px] border-[4px] border-background bg-card shadow-[var(--shadow-card)]"
          style={{
            width: t.w,
            height: t.h,
            zIndex: t.z,
            transform: `translateX(calc(-50% + ${t.x}px)) translateY(${t.y}px) rotate(${t.r}deg)`,
          }}
        >
          {i === 2 ? (
            <>
              <span className="absolute top-1 right-1 rounded-[3px] bg-foreground/12 px-1 py-0.5 text-[7px] leading-none font-semibold tracking-[0.08em] uppercase text-foreground">
                Ad
              </span>
              <DemoTile size={18} />
              <span className="mt-1.5 w-full text-center text-[8px] leading-[1.15] font-semibold text-foreground/75">
                Your product
              </span>
            </>
          ) : (
            <span className="block h-full w-full bg-foreground/[0.06]" />
          )}
        </div>
      ))}
    </div>
  );
}

/** The line above the archive, sized like the intro's sponsor row. On the page it sits on the
 *  card tone; the sheet is card-toned already, so here it takes the page's ground instead. */
function DemoRow() {
  return (
    <div
      aria-hidden="true"
      className="flex items-center gap-3 rounded-lg bg-background px-3.5 py-2.5 ring-1 ring-border"
    >
      <DemoTile />
      <span className="min-w-0 truncate text-[15px]">
        <span className="text-foreground">Your product</span>: what it does, in one line
      </span>
      <AdLabel className="ml-auto" focusable={false} />
      <ArrowUpRightIcon className="opacity-60" />
    </div>
  );
}

/** The card that shows up inside the grid: the same picture frame, Ad label and title line the
 *  wall draws, with a grey stand-in for the sponsor's og:image. */
function DemoCard() {
  return (
    <div aria-hidden="true" className="w-full max-w-[300px]">
      <div
        className={`relative ${SPONSOR_FRAME} overflow-hidden rounded-2xl bg-background ring-1 ring-border`}
      >
        <div className="flex h-full w-full items-center justify-center bg-foreground/[0.06]">
          <DemoTile size={44} />
        </div>
        <AdLabel onImage corner="right" focusable={false} />
      </div>
      <div className="mt-3 flex items-start gap-2 px-1">
        <div className="min-w-0 flex-1">
          <p className="text-lg text-foreground">Your product</p>
          <p className="mt-0.5 text-[12px] leading-snug">What it does, in one line</p>
        </div>
        <ArrowUpRightIcon className="mt-1 shrink-0 opacity-60" />
      </div>
    </div>
  );
}

/** One placement: its number, its name, what it buys, and the specimen underneath. No frame
 *  around it — the sheet is the frame. A hairline is all that separates one place from the next. */
function SponsorSlot({
  n,
  title,
  copy,
  children,
}: {
  n: string;
  title: string;
  copy: string;
  children: React.ReactNode;
}) {
  return (
    <li className="pt-12 pb-12 first:pt-0 last:pb-0">
      <div className="flex items-baseline gap-3">
        <span className="w-5 shrink-0 text-[11px] tabular-nums text-muted-foreground/70">{n}</span>
        <h3 className="text-[15px] leading-tight font-semibold text-foreground">{title}</h3>
      </div>
      <p className="mt-4 max-w-[46ch] pl-8 text-[14px] leading-[1.7]">{copy}</p>
      <div className="mt-10">{children}</div>
    </li>
  );
}

/**
 * Sponsors, in the same sheet as everything else. It opens on the three places a product can
 * sit — with the specimens above — and closes on the address, with the same pair of buttons the
 * submit sheet uses: one to open the mail client, one to copy the address.
 */
function SponsorOverlay({
  open,
  onClose,
  returnFocusTo,
}: {
  open: boolean;
  onClose: () => void;
  returnFocusTo: React.RefObject<HTMLButtonElement | null>;
}) {
  const sheetDrag = useSheetDrag(onClose);
  const [copied, setCopied] = useState(false);
  const mailto = `mailto:${SUBMIT_EMAIL}?subject=${encodeURIComponent("Sponsoring tweetfolio")}`;

  useEffect(() => {
    if (!open) setCopied(false);
  }, [open]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(SUBMIT_EMAIL);
      setCopied(true);
      track("sponsor_copy", { name: "become one" });
    } catch {
      // Clipboard access can be refused outright; the address is on screen and selectable.
      setCopied(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        hideClose
        overlayClassName="bg-background/70 backdrop-blur-sm"
        className={`${SHEET} ${SHEET_SPONSOR}`}
        {...sheetDrag}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusTo.current;
          if (!trigger) return;
          event.preventDefault();
          trigger.focus();
        }}
      >
        <Grabber />
        <div className="mx-auto w-full max-w-[34rem]">
          <DialogTitle className="text-[17px] leading-tight font-semibold text-foreground">
            Sponsor tweetfolio
          </DialogTitle>
          <DialogDescription className="mt-4 max-w-[52ch] text-[14.5px] leading-[1.7]">
            Not a banner. People come here to look at design, closely and on purpose, and there are
            three places where a product can stand beside that attention instead of in front of it.
          </DialogDescription>

          <ul className="mt-10 divide-y divide-border/70">
            <SponsorSlot
              n="01"
              title="The fan"
              copy="The five tilted pictures at the top are the whole first screen, and the middle one is the top spot. We fill it with your og:image — the card your site already publishes for link previews — so there is nothing to send us. No og:image yet? Then the tile carries your mark on our own ground instead. The spot is drawn fresh on every visit, so when several sponsors sit in the fan they take turns in the middle."
            >
              <DemoFan />
            </SponsorSlot>
            <SponsorSlot
              n="02"
              title="The line"
              copy="One row above the archive, in the intro where the page says what it is. Everyone who opens tweetfolio sees it exactly once, and it never breaks a scroll."
            >
              <DemoRow />
            </SponsorSlot>
            <SponsorSlot
              n="03"
              title="In the archive"
              copy="A card inside the grid, every ninth post, starting after the second and never in the top row. It uses your og:image as its picture, with your name and one line beneath it, and wears the same ad label as the other two."
            >
              <DemoCard />
            </SponsorSlot>
          </ul>

          <p className="mt-10 max-w-[52ch] text-[14px] leading-[1.7]">
            One sponsor in the intro row, one in the grid. The fan holds up to five, and its middle
            tile — the top spot — is drawn fresh on every visit, so nobody keeps it. No ad network,
            no tracking pixels, and nothing to send us but a link.
          </p>

          {/* The address sits there to be read and selected; the two buttons below it do the
              work, in the same shape as the submit sheet's Send link — one filled action, one
              quiet one. The copy fallback is not decoration: a mailto: does nothing at all on a
              desktop with no mail client configured, and then the address is all that is left. */}
          <div className="mt-10 border-t border-border pt-8">
            <p className="text-[13px] text-muted-foreground">Write to</p>
            <p className="mt-3 text-[17px] leading-tight font-medium text-foreground select-all">
              {SUBMIT_EMAIL}
            </p>
            {/* Full width and stacked on a phone: a right-hugging pair left a hand's width of
                empty sheet beside it and broke onto two ragged lines on the narrowest screens.
                From sm up it sits inline and right-aligned, where the submit sheet puts its own
                button. The copy button holds one width in both states, so "Copied" does not
                slide the primary under the reader's finger. */}
            <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <button
                type="button"
                onClick={copy}
                className="w-full rounded-md bg-muted px-3 py-2 text-sm font-medium text-foreground ring-1 ring-border transition hover:bg-foreground/10 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden sm:min-w-[7.5rem] sm:w-auto sm:py-1.5"
              >
                {copied ? "Copied" : "Copy address"}
              </button>
              <a
                href={mailto}
                onClick={() => track("sponsor_mail", { name: "become one" })}
                className="w-full rounded-md bg-foreground px-3 py-2 text-center text-sm font-medium text-background transition hover:opacity-90 focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden sm:w-auto sm:py-1.5"
              >
                Open email app
              </a>
            </div>
          </div>
          {/* Announced, not printed: the button label already says it happened. */}
          <p aria-live="polite" className="sr-only">
            {copied ? `${SUBMIT_EMAIL} is on your clipboard.` : ""}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The legal pages, one click from the intro. There is no footer to carry them: under an endless
 * archive a footer is a place nobody arrives at, and in Germany the Impressum has to be reachable
 * at any time. Hence a sheet, not a scroll target.
 */
function LegalOverlay({
  open,
  onClose,
  returnFocusTo,
}: {
  open: boolean;
  onClose: () => void;
  returnFocusTo: React.RefObject<HTMLButtonElement | null>;
}) {
  const sheetDrag = useSheetDrag(onClose);
  /* The sheet closes as a page is followed. A modified click opens it in another tab, so the
   * reader stays where they were. */
  const follow = (event: React.MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        hideClose
        overlayClassName="bg-background/70 backdrop-blur-sm"
        className={`${SHEET} ${SHEET_TALL}`}
        {...sheetDrag}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusTo.current;
          if (!trigger) return;
          event.preventDefault();
          trigger.focus();
        }}
      >
        <Grabber />
        <div className="mx-auto w-full max-w-[34rem]">
          <DialogTitle className="text-[17px] leading-tight font-semibold text-foreground">
            Legal
          </DialogTitle>
          <DialogDescription className="mt-2 text-sm leading-relaxed">
            tweetfolio is an archive of links. Every post stays on X and belongs to the person who
            made it.
          </DialogDescription>
          {/* The pages come from src/lib/legal.ts, the same list each policy's heading and footer
              read — the sheet cannot offer a page that does not exist, or miss one that does. */}
          <ul className="mt-5 space-y-3">
            {LEGAL_PAGES.map((link) => (
              <li key={link.path}>
                <a href={link.path} onClick={follow} className={INLINE_LINK}>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
          {/* Not a policy, so not in the list above — that list is what every page's footer and
              the sitemap read. The sheet is still where the small print lives, and a reader who
              wants to query the site rather than read it should find the manual here. */}
          <p className="mt-6 border-t border-border/70 pt-4 text-sm leading-relaxed">
            Reading the site with a script? The{" "}
            <a href={SEARCH_DOC_PATH} onClick={follow} className={INLINE_LINK}>
              search API
            </a>{" "}
            is its manual: both methods, every status and the limits.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The note behind the archive. It lives in a modal so the page itself stays one line long:
 * a named person with a short text and a signature, nothing else. 40% of the viewport keeps it
 * a glance rather than a page, and it scrolls on its own if a long text ever needs it.
 */
/**
 * The note's portrait. Fixed-positioned and cursor-tracking like the list view's preview,
 * so hovering the name never has to push the note around, and flipped to the other side
 * of the pointer near an edge so it never leaves the window. Rendered into the body
 * because the sheet animates a transform, which would otherwise become the containing
 * block for a fixed element and drag it along.
 */
function AboutPhoto({ x, y }: { x: number; y: number }) {
  const SIZE = 168;
  const GAP = 18;
  const PAD = 8;
  const left = x + GAP + SIZE + PAD <= window.innerWidth ? x + GAP : Math.max(PAD, x - GAP - SIZE);
  const top = y + GAP + SIZE + PAD <= window.innerHeight ? y + GAP : Math.max(PAD, y - GAP - SIZE);

  return createPortal(
    <Img
      src="/benjamin.jpg"
      alt=""
      aria-hidden="true"
      draggable={false}
      className="pointer-events-none fixed z-[60] max-w-none select-none rounded-2xl object-cover object-[center_22%] ring-1 ring-border shadow-[var(--shadow-card)]"
      style={{ left, top, width: SIZE, height: SIZE }}
    />,
    document.body,
  );
}

function AboutOverlay({
  open,
  onClose,
  returnFocusTo,
}: {
  open: boolean;
  onClose: () => void;
  returnFocusTo: React.RefObject<HTMLButtonElement | null>;
}) {
  const sheetDrag = useSheetDrag(onClose);
  /* The portrait rides the pointer, so its position lives here the way the list view's
     preview does; null means nothing is hovering and nothing is drawn. */
  const [photo, setPhoto] = useState<{ x: number; y: number } | null>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        hideClose
        overlayClassName="bg-background/70 backdrop-blur-sm"
        /* A sheet, not a card: full width, on the bottom edge, rising from it. No close icon —
           the overlay and a downward swipe are the ways out. */
        className={`${SHEET} ${SHEET_TALL}`}
        {...sheetDrag}
        /* Nothing in the note needs focus on open; leaving it alone keeps the portrait closed
           and the keyboard ring off until someone actually tabs in. */
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => {
          const trigger = returnFocusTo.current;
          if (!trigger) return;
          event.preventDefault();
          trigger.focus();
        }}
      >
        <Grabber />
        {/* No visible title: the sheet only opens when someone asks for it, so a heading over
            the note would be label on a label. It stays in the markup, unrendered, because a
            dialog without an accessible name announces itself as just "dialog". */}
        <DialogTitle className="sr-only">About</DialogTitle>
        {/* The note is a column, not a banner: pinned to a comfortable measure so the lines
            never run the width of a laptop, with the pointer's photo tracking anywhere over it. */}
        <div
          className="mx-auto w-full max-w-[34rem]"
          onMouseEnter={(event) => setPhoto({ x: event.clientX, y: event.clientY })}
          onMouseMove={(event) => setPhoto({ x: event.clientX, y: event.clientY })}
          onMouseLeave={() => setPhoto(null)}
        >
          <DialogDescription className="space-y-4 text-sm leading-relaxed">
            <span className="block">
              I'm{" "}
              <button
                type="button"
                aria-expanded={photo !== null}
                /* Touch has no hover, so a tap pins the portrait beside the name and a second
                   tap lets it go. Mouse clicks are left alone: there the hover already holds it,
                   and a click would only flicker it off. */
                onClick={(event) => {
                  if (!window.matchMedia("(hover: none)").matches) return;
                  if (photo) {
                    setPhoto(null);
                    return;
                  }
                  const box = event.currentTarget.getBoundingClientRect();
                  setPhoto({ x: box.right, y: box.top });
                }}
                onFocus={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  setPhoto({ x: box.right, y: box.top });
                }}
                onBlur={() => setPhoto(null)}
                className="inline-block cursor-default rounded-sm text-left text-foreground focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden"
              >
                Benjamin
                <span className="text-[13px] tracking-tight text-muted-foreground/85">
                  {" "}
                  (hover for photo)
                </span>
              </button>
              {
                ", and design has been my thing since I was a teenager: first sketching, then screens, now whole products. What still gets me is the small stuff, a label that finally says the right thing, a flow that stops making people think."
              }
            </span>
            <span className="block">
              I work as a UX/UI designer at{" "}
              <a
                href="https://syndicate.de/"
                target="_blank"
                rel="noreferrer"
                className={INLINE_LINK}
              >
                Syndicate Design AG
              </a>{" "}
              while studying media design at{" "}
              <a
                href="https://www.iu.de/en/"
                target="_blank"
                rel="noreferrer"
                className={INLINE_LINK}
              >
                IU Hamburg
              </a>
              . Outside the job and the studies I build websites in Framer, and I care about being
              found as much as about the look: SEO, and GEO for the answer engines that quote a page
              instead of listing it. The rest is here: every post stopped my scroll, and I filed it
              by hand. No algorithm, no queue. Send me what belongs.
            </span>
          </DialogDescription>
        </div>
        {/* The handwriting signs the note itself, so it sits where a signature belongs: under
            the words, above the list of where else to find him. Inlined rather than linked so
            there is no file to right-click, save or open on its own. */}
        <div className="mx-auto mt-7 flex w-full max-w-[34rem] justify-start">
          <span
            role="img"
            aria-label="Benjamin's signature"
            className="signature-art pointer-events-none block select-none [&>svg]:block [&>svg]:h-14 [&>svg]:w-auto"
            dangerouslySetInnerHTML={SIGNATURE_HTML}
          />
        </div>
        <div className="mx-auto mt-8 w-full max-w-[34rem]">
          <h3 className="text-[11px] uppercase tracking-wider text-muted-foreground">Elsewhere</h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {SOCIALS.map(({ label, href, Icon }) => (
              <li key={href}>
                <a href={href} target="_blank" rel="noreferrer" className={SHEET_BUTTON}>
                  <Icon size={14} />
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </div>

        <div className="mx-auto mt-7 w-full max-w-[34rem]">
          <h3 className="text-[11px] uppercase tracking-wider text-muted-foreground">
            Other projects
          </h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {PROJECTS.map((project) => (
              <li key={project.href}>
                {/* Each project introduces itself with its own mark in the button's first slot:
                    savault's favicon, studenta's logo, drawn inline so it tints with the label
                    beside it rather than carrying a grey tile of its own. */}
                <a href={project.href} target="_blank" rel="noreferrer" className={SHEET_BUTTON}>
                  {project.icon ? (
                    <Img
                      src={project.icon}
                      alt=""
                      width={18}
                      height={18}
                      className="size-[18px] shrink-0 rounded-[4px]"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="grid size-[18px] shrink-0 place-items-center"
                    >
                      {project.mark ? <project.mark size={14} /> : null}
                    </span>
                  )}
                  {project.name}
                </a>
              </li>
            ))}
          </ul>
        </div>

        {photo ? <AboutPhoto x={photo.x} y={photo.y} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The strip above the wall: what arrived since the reader's last visit and a way to put the whole
 * thing away. Each card links to its anchor, so the wall's own jump does the scrolling — including
 * widening the page when the card is further down than the first page of cards.
 */
function NewStrip({
  posts,
  since,
  isNew,
  onDismiss,
}: {
  posts: Tweet[];
  since: string;
  /** False when nothing arrived, and the strip stands in as the newest posts. */
  isNew: boolean;
  onDismiss: () => void;
}) {
  return (
    <div
      data-markdown="skip"
      role="region"
      aria-label="New since your last visit"
      className="mb-8 rounded-xl bg-muted p-3"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span>
          {isNew ? (
            <>
              <span className="text-foreground">{posts.length}</span> new since {since}
            </>
          ) : (
            "The newest posts"
          )}
        </span>
        <button type="button" onClick={onDismiss} className={`${PILL} ml-auto`}>
          dismiss
        </button>
      </div>
      <ScrollRow className="mt-3 flex gap-2 overflow-x-auto">
        {posts.map((t) => {
          /* A clip shows its poster; a clip without one keeps the empty tile rather than
           * pointing an img at a video file. A picture offers its small copy for the 36px tile. */
          const still = t.media?.type === "video" ? t.media.poster : t.media?.src;
          const stillSrcSet = t.media?.type === "photo" ? photoSrcSet(t.media) : undefined;
          return (
            <a
              key={t.id}
              href={`#post-${t.id}`}
              className="flex w-44 shrink-0 items-center gap-2 rounded-lg bg-background p-1.5 transition hover:bg-card"
            >
              <span className="size-9 shrink-0 overflow-hidden rounded-md bg-muted">
                {still ? (
                  <Img
                    src={still}
                    srcSet={stillSrcSet}
                    sizes={THUMB_IMAGE_SIZES}
                    alt=""
                    loading="lazy"
                    className="size-9 object-cover"
                  />
                ) : null}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[12px] text-foreground">
                  {t.authorName || "A post"}
                </span>
                <span className="block truncate text-[11px]">
                  {t.date ? fmt(t.date) : (t.category ?? "")}
                </span>
              </span>
            </a>
          );
        })}
      </ScrollRow>
    </div>
  );
}

function Index() {
  const { data } = useSuspenseQuery(tweetsQuery);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [submitOpen, setSubmitOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [sponsorOpen, setSponsorOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  /* The pointer's post preview. It outlives the pointer leaving the row, so the panel comes back
   * where it was, and is cleared whenever the wall itself changes. The clip it may hold lives in
   * ListClip, which keeps its own element. */
  const [preview, setPreview] = useState<{
    tweet: Tweet;
    x: number;
    y: number;
    active: boolean;
  } | null>(null);
  /* A phone's first tap on a list row: the media on its own, centred, before any link. */
  const [peek, setPeek] = useState<Tweet | null>(null);
  /* The peek is fading out: it stays in the tree, and in ListClip, until the fade is over. */
  const [peekClosing, setPeekClosing] = useState(false);
  const peekTimer = useRef<number | null>(null);
  /* The peek's link, measured by ListClip: the clip has to sit exactly where the link was drawn. */
  const peekLinkRef = useRef<HTMLAnchorElement>(null);
  /* The phone breakpoint, where a row's tap previews instead of leaving the page at once. */
  const [compact, setCompact] = useState(false);
  /* One follower for the whole wall, fed by whichever post the pointer is on. */
  const hint = usePostHint();
  const [shown, setShown] = useState(PAGE_SIZE);
  /* The cards that arrived since the reader's last visit, read after mount: the server has no
   * storage, so the first paint must not depend on it. */
  const [fresh, setFresh] = useState<{ at: string; posts: Tweet[]; isNew: boolean } | null>(null);
  const [stripHidden, setStripHidden] = useState(false);
  /* The post the die picked; a fresh object on every roll restarts the landing even when the
   * die lands on the same card twice. */
  const [lit, setLit] = useState<{ id: string } | null>(null);
  /* The pick is on screen and its spotlight has landed; the tag pops in and the timer starts. */
  const [landed, setLanded] = useState(false);
  /* The die is tumbling and the page is gliding towards the pick. */
  const rolling = lit !== null && !landed;

  useEffect(() => {
    const query = window.matchMedia("(max-width: 639px)");
    const sync = () => {
      setCompact(query.matches);
      if (!query.matches) setPeek(null);
    };
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  // The panel is fixed to client coordinates, so any scroll or resize would leave it
  // floating beside a pointer that is no longer over the row it describes.
  useEffect(() => {
    /* Hidden rather than removed: the panel must not float beside a pointer that is no longer
     * over the row, but the clip it holds should not have to be read again after a scroll. */
    const dismiss = () => setPreview((prev) => (prev ? { ...prev, active: false } : prev));
    window.addEventListener("scroll", dismiss, { passive: true, capture: true });
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, []);
  const submitTriggerRef = useRef<HTMLButtonElement>(null);
  const aboutTriggerRef = useRef<HTMLButtonElement>(null);
  const sponsorTriggerRef = useRef<HTMLButtonElement>(null);
  const legalTriggerRef = useRef<HTMLButtonElement>(null);
  const tag = search.tag ?? "All";
  const cat = search.cat ?? "All";
  const view: View = search.view ?? "grid";
  const urlQuery = search.q ?? "";
  const author = search.author ?? "";
  const sort = search.sort;
  const [query, setQuery] = useState(urlQuery);
  const [sortOpen, setSortOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const sortButtonRef = useRef<HTMLButtonElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const pushedQuery = useRef(urlQuery);

  // A query or filter change re-orders the rows under a stationary pointer, and what was
  // already read of the old result should not decide how far the new one is paged.
  useEffect(() => {
    setPreview(null);
    setPeek(null);
    setShown(PAGE_SIZE);
    setLit(null);
  }, [query, tag, cat, view, author, sort]);

  // resetScroll stays off: changing a filter, the view or the query is not navigation,
  // and the router's default scroll-to-top made the page jump under the pointer.
  const commit = (next: Search) => {
    void navigate({ to: "/", replace: true, search: cleanSearch(next), resetScroll: false });
  };

  // The shelf is this browser's own list of post ids, with no account behind it. The link
  // carries it too, so ?shelf=… opens the same few posts for someone else.
  const [saved, setSaved] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const shelfIds = parseShelf(search.shelf);
  const shelfOn = shelfIds.length > 0;
  const shelfSet = new Set(shelfIds);
  const savedSet = new Set(saved);

  // Read after mount: the first paint has to agree with the server, which has no storage.
  useEffect(() => {
    setSaved(readShelf());
  }, []);

  // The ids on the wall are what the next visit compares against, so they are written now,
  // not when the reader leaves: a closed tab still counts as having seen this wall.
  const posts = data.tweets;
  useEffect(() => {
    const visit = readVisit();
    const arrived = visit ? unseen(visit.ids, posts).slice(0, MAX_NEW) : [];
    const isNew = arrived.length > 0;
    /* The strip stays on the wall whether or not something arrived: without a new id it shows
     * the newest posts, so the row is always there to be read and to be tested. */
    const shown = isNew
      ? arrived
      : orderPosts(posts, "newest", new Set<string>()).slice(0, MAX_NEW);
    setFresh(shown.length > 0 ? { at: visit?.at ?? "", posts: shown, isNew } : null);
    writeVisit(posts.map((post) => post.id));
  }, [posts]);

  const savePost = (id: string) => {
    const next = toggleShelfId(saved, id);
    setSaved(next);
    writeShelf(next);
    // While the shelf is what is on screen, the link has to follow what is on it — taking
    // the last post off goes back to the archive rather than to an empty link.
    if (shelfOn) commit({ ...search, q: query, shelf: shelfParam(next) });
  };

  // Two records on purpose: the telemetry line in the host logs, and today's count that the
  // "Trending" mark reads. Neither is awaited, so X opens at once.
  const noteClick = (t: Tweet, view?: View) => {
    track("post_click", { id: t.id, tag, cat, ...(view ? { view } : {}) });
    void recordPostClick({ data: { id: t.id } }).catch(() => {});
  };

  /* Opening clears a pending close, so a timer left over from the last peek cannot take the new
   * one away. Closing only starts the fade; PEEK_FADE_MS later the peek leaves the tree. */
  const showPeek = (t: Tweet) => {
    if (peekTimer.current !== null) window.clearTimeout(peekTimer.current);
    peekTimer.current = null;
    setPeekClosing(false);
    setPeek(t);
  };

  const hidePeek = () => {
    setPeekClosing(true);
    if (peekTimer.current !== null) window.clearTimeout(peekTimer.current);
    peekTimer.current = window.setTimeout(() => {
      peekTimer.current = null;
      setPeek(null);
      setPeekClosing(false);
    }, PEEK_FADE_MS);
  };

  const toggleShelfView = () => {
    if (shelfOn) commit({ ...search, q: query, shelf: "" });
    else if (saved.length > 0) commit({ ...search, q: query, shelf: shelfParam(saved) });
  };

  const copyShelf = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard permission: the address bar already shows the shelf.
    }
  };

  // Back/forward or a pasted link changes the URL; mirror it in the input.
  useEffect(() => {
    if (urlQuery === pushedQuery.current) return;
    pushedQuery.current = urlQuery;
    setQuery(urlQuery);
  }, [urlQuery]);

  // Typing stays local until it pauses, then lands in the URL as ?q=.
  useEffect(() => {
    if (query === pushedQuery.current) return;
    const timer = setTimeout(() => {
      pushedQuery.current = query;
      commit({ ...search, q: query });
      track("search", { chars: String(query.length) });
    }, 300);
    return () => clearTimeout(timer);
  });

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      /* A slash belongs to the field or sheet the reader is typing in: the submit form asks for a
       * link full of slashes, and an open sheet keeps the keyboard to itself. */
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']")) {
        return;
      }
      if (document.querySelector("[role='dialog']")) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const setTag = (value: string) => {
    track("filter", { kind: "tag", value });
    commit({ ...search, tag: value, q: query });
  };
  const setCat = (value: string) => {
    track("filter", { kind: "category", value });
    commit({ ...search, cat: value, q: query });
  };
  const setView = (value: View) => {
    track("filter", { kind: "view", value });
    commit({ ...search, view: value, q: query });
  };
  const setSort = (value: Sort | undefined) => {
    track("filter", { kind: "sort", value: value ?? "curated" });
    const next: Search = { ...search, q: query };
    if (value) next.sort = value;
    else delete next.sort;
    commit(next);
  };
  // Every entry carries the handle it was posted under, so the author is a filter like a
  // tag: one click shows the rest of their work.
  const setAuthor = (handle: string) => {
    const wanted = cleanAuthor(handle);
    track("filter", { kind: "author", value: wanted });
    const next: Search = { ...search, q: query };
    if (wanted) next.author = wanted;
    else delete next.author;
    commit(next);
  };

  // A menu floating over the rows closes the way a menu should: a click anywhere else, or
  // Escape — which hands focus back to the button that opened it.
  useEffect(() => {
    if (!sortOpen) return;
    const close = (event: Event) => {
      const viaKeyboard = event instanceof KeyboardEvent;
      if (viaKeyboard && event.key !== "Escape") return;
      const target = event.target as HTMLElement | null;
      if (!viaKeyboard && target?.closest("[data-sort-menu]")) return;
      setSortOpen(false);
      if (viaKeyboard) sortButtonRef.current?.focus();
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [sortOpen]);

  // Opening the order menu puts the keyboard on the chosen entry, so the arrow keys can move
  // from there instead of starting outside the menu.
  useEffect(() => {
    if (!sortOpen) return;
    const menu = sortMenuRef.current;
    const current =
      menu?.querySelector<HTMLButtonElement>('[role="menuitemradio"][aria-checked="true"]') ??
      menu?.querySelector<HTMLButtonElement>('[role="menuitemradio"]');
    current?.focus();
  }, [sortOpen]);

  const moveSortFocus = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'),
    );
    if (items.length === 0) return;
    if (event.key === "Tab") {
      event.preventDefault();
      setSortOpen(false);
      sortButtonRef.current?.focus();
      return;
    }
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = index < 0 ? 0 : (index + 1) % items.length;
    else if (event.key === "ArrowUp") next = index <= 0 ? items.length - 1 : index - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    if (next === null) return;
    event.preventDefault();
    items[next]?.focus();
  };

  const archive = data.tweets;

  const found = (xs: string[]) => Array.from(new Set(xs));
  const tagList = found(archive.flatMap((t) => t.tags));
  const catList = found(archive.flatMap((t) => (t.category ? [t.category] : [])));
  const tags = ["All", ...tagList];
  const cats = ["All", ...catList];

  const activeQuery = query.trim();
  const filterSummary = [
    tag !== "All" ? `the ${tag} tag` : "",
    cat !== "All" ? `the ${cat} category` : "",
    author ? `posts by @${author}` : "",
    shelfOn ? "your shelf" : "",
  ]
    .filter(Boolean)
    .join(" and ");

  const trending = new Set(data.trending);
  // Filters narrow the archive and a query keeps only what it matches. Relevance ranks those
  // hits unless the reader has picked an order. Without a query the order decides, and the
  // default is still the curator's own.
  const filtered = archive.filter(
    (t) =>
      (tag === "All" || t.tags.includes(tag)) &&
      (cat === "All" || t.category === cat) &&
      (!shelfOn || shelfSet.has(t.id)) &&
      matchesAuthor(t, author),
  );
  // A chosen order wins over relevance: the menu says which order the list is in, and it should
  // not say that while the list is in another one. Relevance is what a query falls back to.
  const hits = activeQuery
    ? filtered
        .map((t) => ({ t, score: scorePost(activeQuery, t) }))
        .filter(({ score }) => score > 0)
    : null;
  const list = hits
    ? sort
      ? orderPosts(
          hits.map(({ t }) => t),
          sort,
          trending,
        )
      : hits
          .sort((a, b) => b.score - a.score || (b.t.date ?? "").localeCompare(a.t.date ?? ""))
          .map(({ t }) => t)
    : orderPosts(filtered, sort, trending);

  const visible = list.slice(0, shown);

  /* The die picks from the filtered wall, not just the first page: the wall grows to include
   * the pick first, then the effect below glides to it and lights it. The address takes the
   * anchor, so a rolled post can be shared. */
  const roll = () => {
    if (list.length === 0 || rolling) return;
    const picked = pickRoll(list, lit?.id, Math.random);
    if (!picked) return;
    const { pick, index } = picked;
    /* Load the pick plus one page below it, so the wall does not grow again while the eye
     * travels: in a two-column wall, more cards can rebalance the columns and move the pick
     * out from under the glide. */
    setShown((count) => Math.max(count, Math.min(list.length, index + PAGE_SIZE)));
    setLanded(false);
    setLit({ id: pick.id });
    window.history.replaceState(null, "", `#post-${pick.id}`);
    track("roll", { id: pick.id });
  };

  /* A gentle glide for most readers and none for those who asked for less. The card stays lit
   * after the page lands, so the ring, the pulse and the tag are seen on arrival, not off
   * screen; the timer clears them once the eye has had its moment. */
  useEffect(() => {
    if (!lit) return;
    const card = document.getElementById(`post-${lit.id}`);
    if (!card) {
      setLit(null);
      return;
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    card.querySelector<HTMLAnchorElement>("a")?.focus({ preventScroll: true });
    let cancelled = false;
    let timer: number | undefined;

    const land = () => {
      if (cancelled) return;
      setLanded(true);
      timer = window.setTimeout(() => setLit(null), reduce ? 2200 : 4600);
    };

    const stop = smoothScrollTo(card, { reduce, onDone: land });
    return () => {
      cancelled = true;
      stop();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [lit]);

  /* A search answer links to `/?q=…#post-<id>`, and the wall draws one page at a time, so the
   * card can be further down than anything on screen. The page is widened to it and the jump
   * waits until it exists; `jumped` keeps an ordinary re-render from pulling the reader back. */
  const [target, setTarget] = useState<string | null>(() =>
    typeof window === "undefined" ? null : window.location.hash.slice(1) || null,
  );
  const jumped = useRef<string | null>(null);
  useEffect(() => {
    const read = () => setTarget(window.location.hash.slice(1) || null);
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {
    if (!target || jumped.current === target) return;
    const at = list.findIndex((t) => `post-${t.id}` === target);
    if (at < 0) return;
    if (at >= shown) {
      setShown(at + 1);
      return;
    }
    const card = document.getElementById(target);
    if (!card) return;
    jumped.current = target;
    card.scrollIntoView({ block: "start" });
  }, [target, list, shown]);

  const gridItems: React.ReactNode[] = [];
  visible.forEach((t, i) => {
    const card = (
      <Card
        key={t.id}
        t={t}
        snippet={activeQuery && t.media ? highlightSnippet(t.text, activeQuery) : []}
        onOpen={() => noteClick(t)}
        onAuthor={setAuthor}
        saved={savedSet.has(t.id)}
        onSave={() => savePost(t.id)}
        trending={trending.has(t.id)}
        hint={hint}
        lit={lit?.id === t.id ? (landed ? "landed" : "target") : null}
      />
    );
    const s = sponsors[Math.floor(i / 9) % sponsors.length];
    /* Every ninth card carries the ad, starting after the second post: grouped with the post
     * above it so the columns cannot break between them, which keeps the ad in the second or
     * third row instead of landing at the top of a column. */
    if (i % 9 === 1 && s) {
      gridItems.push(
        <div key={`group-${i}`} className="break-inside-avoid">
          {card}
          <SponsorCard key={`s${i}`} s={s} />
        </div>,
      );
    } else {
      gridItems.push(card);
    }
  });

  return (
    <div className="min-h-screen bg-background text-[15px] text-muted-foreground">
      <div className="pointer-events-none fixed inset-x-0 top-0 z-20 h-10 bg-linear-to-b from-background to-transparent" />
      {/* The hero strip shows the same pictures again; an agent reading the page has the cards. */}
      <div className="mx-auto mt-16 px-4" data-markdown="skip">
        <Fan items={data.hero} />
      </div>

      <div className="mx-auto mt-14 w-full max-w-[760px] px-4">
        <main>
          <div className="space-y-6 px-2">
            <div className="space-y-3">
              <h1 className="leading-relaxed">
                This is{" "}
                {/* The mark stands beside the name in the same white ink, sized a little larger
                    than the line so the logo reads before the sentence does. The two stay on
                    one line together, so a wrap never leaves the bird on its own. */}
                <span className="brand-lockup inline-flex items-center gap-1.5 whitespace-nowrap align-middle font-medium text-foreground">
                  <TweetfolioMark size={20} className="brand-mark shrink-0" />
                  tweetfolio
                </span>
                , a hand-picked archive of the coolest design posts on X.
              </h1>
              <p className="flex flex-wrap items-center gap-2 text-sm">
                Made by{" "}
                <a href="https://bremlo.uk" target="_blank" rel="noreferrer" className={PILL}>
                  <GlobeIcon size={13} />
                  bremlo.uk
                </a>
                {/* The personal note lives behind this pill: the page stays as short as the
                    archive deserves, and the voice is one click away. A sheet has no address,
                    so the button is nothing to an agent and stays out of the markdown. */}
                <button
                  ref={aboutTriggerRef}
                  onClick={() => setAboutOpen(true)}
                  className={PILL}
                  data-markdown="skip"
                >
                  about
                </button>
                {/* One click from the first screen: the legal pages cannot sit at the end of an
                    endless list and still count as "unmittelbar erreichbar". */}
                <button
                  ref={legalTriggerRef}
                  onClick={() => setLegalOpen(true)}
                  className={PILL}
                  data-markdown="skip"
                >
                  legal
                </button>
              </p>
            </div>
            <p className="pt-4">
              <span className="text-foreground">{data.tweets.length}</span> posts and counting.{" "}
              {/* The invitation opens the sheet; without the button it is a question with no
                  answer a machine can act on, so the count keeps its line and this does not. */}
              <span data-markdown="skip">
                Saw one that belongs here?{" "}
                <button
                  ref={submitTriggerRef}
                  onClick={() => {
                    track("submit_open", { source: "intro" });
                    setSubmitOpen(true);
                  }}
                  className={PILL}
                >
                  submit it
                </button>
              </span>
            </p>
            {/* Sponsored placements are for a reader of the wall, not for its text. */}
            <div data-markdown="skip">
              <p className="flex items-center gap-2 text-sm">
                Sponsors{" "}
                {/* The address inside the sheet, not in the link: a mailto: that opens nothing
                    leaves the reader with no way to reach anyone. */}
                <button
                  ref={sponsorTriggerRef}
                  onClick={() => {
                    track("sponsor_open", { source: "intro" });
                    setSponsorOpen(true);
                  }}
                  className={PILL}
                >
                  <span className="wave-text">become one</span>
                </button>
              </p>
              <div className="mt-2">
                {sponsors.map((s) => (
                  <SponsorRow key={s.name} s={s} />
                ))}
              </div>
            </div>
          </div>

          <div className="mt-10 border-t border-border pt-12">
            {/* The strip is about the archive as a whole: under a query or a filter the cards
                it points at may not be on the wall, so it steps aside. */}
            {fresh && !stripHidden && !activeQuery && !filterSummary ? (
              <NewStrip
                posts={fresh.posts}
                since={sinceLabel(fresh.at) || "your last visit"}
                isNew={fresh.isNew}
                onDismiss={() => setStripHidden(true)}
              />
            ) : null}
            <div className="flex gap-2" data-markdown="skip">
              {/* The field and the order control are siblings. A button inside the label would
                  hand focus to the input, and on a phone that opens the keyboard for a control
                  that never types. */}
              <div className="relative flex-1">
                <label className="flex items-center gap-2 rounded-lg bg-muted py-2 pl-3 pr-12">
                  <SearchIcon />
                  <input
                    ref={searchRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search posts"
                    aria-label="Search posts"
                    /* 16px on phones for the same reason as the submit field: iOS zooms into a
                       smaller focused input and never zooms back out. */
                    className="w-full bg-transparent text-base text-foreground outline-hidden placeholder:text-muted-foreground sm:text-[15px]"
                  />
                  <kbd className="px-1.5 text-xs">/</kbd>
                </label>
                {/* Inside the field, outside the label: no chip, no second toolbar, and a
                    hairline so the shortcut key and the control cannot read as one. */}
                <div className="absolute inset-y-0 right-2 flex items-center gap-2" data-sort-menu>
                  <span aria-hidden="true" className="h-3.5 w-px bg-foreground/10" />
                  <div className="relative">
                    <button
                      ref={sortButtonRef}
                      type="button"
                      aria-label={`Order: ${SORT_OPTIONS.find((option) => option.value === (sort ?? "curated"))?.label}`}
                      aria-haspopup="menu"
                      aria-expanded={sortOpen}
                      aria-controls="sort-menu"
                      onClick={() => setSortOpen((open) => !open)}
                      className={`grid h-6 w-6 place-items-center rounded-md transition ${
                        sort ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <SortIcon size={15} />
                    </button>
                    {sortOpen ? (
                      <div
                        ref={sortMenuRef}
                        id="sort-menu"
                        role="menu"
                        aria-label="Order"
                        onKeyDown={moveSortFocus}
                        className="absolute right-0 top-8 z-30 w-44 rounded-lg border border-border bg-card p-1 text-sm shadow-[var(--shadow-card)]"
                      >
                        {SORT_OPTIONS.map((option) => {
                          const chosen = (sort ?? "curated") === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              role="menuitemradio"
                              aria-checked={chosen}
                              tabIndex={chosen ? 0 : -1}
                              onClick={() => {
                                setSortOpen(false);
                                setSort(option.value === "curated" ? undefined : option.value);
                                // The entry unmounts with the menu; focus goes back to its button.
                                sortButtonRef.current?.focus();
                              }}
                              className={`block w-full truncate rounded-md px-2 py-1.5 text-left transition ${
                                chosen
                                  ? "bg-foreground/12 text-foreground"
                                  : "text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
                              }`}
                            >
                              {option.label}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
              <div className="flex gap-0.5 rounded-lg bg-muted p-1">
                {(["list", "grid"] as const).map((v) => (
                  // Explicitly square, and centred rather than stretched: the track is as tall as
                  // the search field, and a chip stretched over it carried padding on one axis
                  // and not the other. 32px with a 4px track is the 40px row exactly.
                  // Track and card are the same grey here, so the chosen view is marked with
                  // foreground alpha and a glyph drawn in one weight; the other waits in muted ink.
                  <button
                    key={v}
                    aria-label={`${v} view`}
                    aria-pressed={view === v}
                    onClick={() => setView(v)}
                    className={`grid size-8 shrink-0 place-items-center self-center rounded-md transition ${
                      view === v
                        ? "bg-foreground/15 text-foreground shadow-[var(--shadow-card)]"
                        : "text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
                    }`}
                  >
                    {v === "list" ? (
                      <ListIcon size={18} solid={view === v} />
                    ) : (
                      <GridIcon size={18} solid={view === v} />
                    )}
                  </button>
                ))}
              </div>
              <button
                aria-label={`Your shelf, ${saved.length} saved`}
                aria-pressed={shelfOn}
                disabled={!shelfOn && saved.length === 0}
                onClick={toggleShelfView}
                // Square, like the view chips beside it: the row is 40px, so 40px is the whole
                // height and the heart sits in a box of its own rather than in a wide one.
                className={`relative grid size-10 shrink-0 place-items-center self-center rounded-lg transition ${
                  shelfOn
                    ? "bg-foreground/15 text-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                } disabled:cursor-default disabled:bg-muted disabled:text-muted-foreground/60`}
              >
                <HeartIcon size={16} filled={shelfOn} />
                {saved.length > 0 ? (
                  <span className="absolute right-1.5 top-1.5 rounded-full bg-foreground px-1 text-[9px] leading-4 text-background tabular-nums">
                    {saved.length}
                  </span>
                ) : null}
              </button>
              {/* The die, square like the shelf beside it: a post without having to choose
                  one, taken from the view that is on screen. */}
              <button
                type="button"
                onClick={roll}
                disabled={list.length === 0}
                aria-busy={rolling}
                aria-label={rolling ? "Rolling the dice…" : "Roll the dice — jump to a random post"}
                title="Roll the dice"
                className={`grid size-10 shrink-0 place-items-center self-center rounded-lg transition enabled:active:scale-90 ${
                  rolling
                    ? "bg-foreground text-background"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                } disabled:cursor-default disabled:text-muted-foreground/60`}
              >
                <DiceIcon size={18} className={rolling ? "dice-rolling" : undefined} />
              </button>
            </div>
            {catList.length > 0 && (
              <ScrollRow
                data-markdown="skip"
                className="mt-3 flex gap-0.5 overflow-x-auto rounded-lg bg-muted p-1 text-sm"
              >
                {cats.map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={cat === k}
                    onClick={() => setCat(k)}
                    className={`shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 transition ${cat === k ? "bg-card text-foreground" : "hover:text-foreground"}`}
                  >
                    {k}
                  </button>
                ))}
              </ScrollRow>
            )}
            {tagList.length > 0 && (
              <ScrollRow
                data-markdown="skip"
                className="mt-3 flex gap-0.5 overflow-x-auto rounded-lg bg-muted p-1 text-sm"
              >
                {tags.map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={tag === t}
                    onClick={() => setTag(t)}
                    className={`shrink-0 rounded-md px-3 py-1.5 transition ${tag === t ? "bg-card text-foreground" : "hover:text-foreground"}`}
                  >
                    {t}
                  </button>
                ))}
              </ScrollRow>
            )}

            {data.stale ? (
              <p className="mt-4 text-xs">
                Showing the last saved copy{savedAt(data.asOf) ? ` from ${savedAt(data.asOf)}` : ""}
                — Notion isn’t answering right now.
              </p>
            ) : null}

            {author ? (
              <p className="mt-4 flex flex-wrap items-center gap-2 text-xs">
                <span>
                  Posts by <span className="text-foreground">@{author}</span>
                </span>
                <button onClick={() => setAuthor("")} className={PILL}>
                  show everyone
                </button>
              </p>
            ) : null}

            {shelfOn ? (
              <p className="mt-4 flex flex-wrap items-center gap-2 text-xs">
                <span>
                  <span className="text-foreground">{list.length}</span> on your shelf
                </span>
                <button onClick={() => void copyShelf()} className={PILL}>
                  {copied ? "link copied" : "copy link"}
                </button>
                <button onClick={() => commit({ ...search, q: query, shelf: "" })} className={PILL}>
                  show everything
                </button>
              </p>
            ) : null}

            {activeQuery && data.connected ? (
              <p className="mt-4 text-xs">
                <span className="text-foreground">{list.length}</span> of {data.tweets.length} posts
                match “{activeQuery}”{filterSummary ? " in this view" : ""}
              </p>
            ) : null}

            {!data.connected ? (
              <Empty
                title="Connect your Notion database"
                body="Link Notion and share a database with a column of X / Twitter post links — they'll show up here."
              />
            ) : data.error ? (
              <Empty title="Nothing to show yet" body={data.error} />
            ) : list.length === 0 ? (
              activeQuery ? (
                <Empty
                  title={`No posts match “${activeQuery}”`}
                  body={`Search checks post text, author names, @handles, tags and categories, and forgives a single typo.${filterSummary ? ` Narrowed to ${filterSummary}.` : ""} Try fewer or different words.`}
                  actions={[
                    { label: "Clear search", onClick: () => setQuery("") },
                    ...(filterSummary
                      ? [{ label: "Clear filters", onClick: () => commit({ q: query }) }]
                      : []),
                  ]}
                />
              ) : (
                <Empty
                  title="No posts in this view"
                  body={`Nothing matches ${filterSummary || "these filters"} yet.`}
                  actions={[{ label: "Clear filters", onClick: () => commit({ q: query }) }]}
                />
              )
            ) : view === "list" ? (
              <ul className="mt-8">
                {visible.map((t) => {
                  const canPreview = !t.degraded && t.media !== null;
                  const rowTrending = trending.has(t.id);
                  const rowText = t.degraded ? "" : t.text;
                  const rowAuthorClass = rowTrending
                    ? "min-w-0 flex-1 sm:flex-none sm:max-w-[45%]"
                    : "max-w-[45%] shrink-0";
                  const rowLit = lit?.id === t.id;
                  const rowLanded = rowLit && landed;
                  return (
                    <li
                      key={t.id}
                      id={`post-${t.id}`}
                      className={`relative rounded-lg transition hover:bg-card/60 ${
                        rowLit ? `roll-lit-row${rowLanded ? " roll-landed" : ""}` : ""
                      }`}
                      onMouseEnter={
                        canPreview && !compact
                          ? (e) =>
                              setPreview({ tweet: t, x: e.clientX, y: e.clientY, active: true })
                          : undefined
                      }
                      onMouseMove={
                        canPreview && !compact
                          ? (e) =>
                              setPreview((prev) =>
                                prev ? { ...prev, x: e.clientX, y: e.clientY } : prev,
                              )
                          : undefined
                      }
                      onMouseLeave={
                        canPreview && !compact
                          ? () =>
                              setPreview((prev) =>
                                prev?.tweet.id === t.id ? { ...prev, active: false } : prev,
                              )
                          : undefined
                      }
                    >
                      {/* The whole row is one link again. Nothing may sit inside that link, so
                          the author (a filter of its own) and the shelf button are lifted above
                          it and catch their own clicks; the date, the gaps and a degraded row
                          all open the post. */}
                      <a
                        href={t.url}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(event) => {
                          // A thumb has no hover to preview with, so the first tap opens the media
                          // and the tap after it follows the row's link. A keyboard's Enter
                          // reports no click count and keeps going straight to the post.
                          if (compact && canPreview && event.detail > 0) {
                            event.preventDefault();
                            showPeek(t);
                            return;
                          }
                          noteClick(t, "list");
                        }}
                        aria-label={
                          t.degraded || !t.authorName
                            ? "Open this post on X"
                            : `Open ${t.authorName}'s post on X`
                        }
                        className="absolute inset-0 rounded-lg focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-hidden"
                      />
                      {/* On a phone the Trending chip squeezes the post text to almost nothing
                          in one line, so a marked row moves the text to its own full-width line
                          and lets the author share the rest of the row with the chip, date and
                          shelf, giving up space when the screen is narrow. From `sm` up everything
                          fits on one line again. */}
                      <div
                        className={`pointer-events-none relative flex items-center px-3 py-3.5 ${
                          rowTrending
                            ? "flex-wrap gap-x-2 gap-y-1.5 sm:flex-nowrap sm:gap-y-2"
                            : "gap-2"
                        }`}
                      >
                        {rowLanded ? <RollTag compact /> : null}
                        {t.degraded || !t.authorName ? (
                          <span
                            className={`truncate text-[17px] text-foreground ${rowAuthorClass}`}
                          >
                            Preview unavailable
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setAuthor(t.authorHandle)}
                            title={`Only posts by ${t.authorName}`}
                            className={`group/author pointer-events-auto text-left text-[17px] text-foreground link-ink ${rowAuthorClass}`}
                          >
                            <AuthorLabel name={t.authorName} handle={t.authorHandle} />
                          </button>
                        )}
                        <span
                          className={`min-w-0 truncate text-[17px] text-muted-foreground ${
                            rowTrending
                              ? rowText
                                ? "order-last basis-full sm:order-none sm:basis-0 sm:grow"
                                : "hidden flex-1 sm:block"
                              : "flex-1"
                          }`}
                        >
                          {rowText}
                        </span>
                        {rowTrending ? <TrendingTag /> : null}
                        {/* Rendered only when there is a date: an empty box would add a gap of
                            its own and the row would stop reading as one evenly spaced line. */}
                        {t.date ? (
                          <span className="shrink-0 text-xs tabular-nums">{fmt(t.date)}</span>
                        ) : null}
                        <SaveButton
                          saved={savedSet.has(t.id)}
                          label={`${savedSet.has(t.id) ? "Remove" : "Add"} ${t.authorName || "this post"} ${savedSet.has(t.id) ? "from" : "to"} your shelf`}
                          onSave={() => savePost(t.id)}
                          className="pointer-events-auto"
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {view === "list" && list.length > visible.length ? (
              <More
                shown={visible.length}
                total={list.length}
                onMore={() => setShown((n) => n + PAGE_SIZE)}
              />
            ) : null}
          </div>
        </main>
      </div>

      {!data.error && list.length > 0 && view === "grid" && (
        <div className="mx-auto mt-10 w-full max-w-[760px] columns-1 gap-4 px-4 sm:columns-2">
          {gridItems}
        </div>
      )}

      {view === "grid" && list.length > visible.length ? (
        <More
          shown={visible.length}
          total={list.length}
          onMore={() => setShown((n) => n + PAGE_SIZE)}
        />
      ) : null}

      {preview ? (
        <ListPreview tweet={preview.tweet} x={preview.x} y={preview.y} active={preview.active} />
      ) : null}

      {peek ? (
        <ListPeek
          tweet={peek}
          linkRef={peekLinkRef}
          closing={peekClosing}
          onClose={hidePeek}
          onOpen={() => noteClick(peek, "list")}
        />
      ) : null}

      {/* Above the peek's own layer, which is transparent: the link underneath still takes the tap. */}
      <ListClip preview={preview} peek={peek} peekLink={peekLinkRef} closing={peekClosing} />

      <PostCursorHint hint={hint} />

      <SubmitOverlay
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        returnFocusTo={submitTriggerRef}
      />
      <SponsorOverlay
        open={sponsorOpen}
        onClose={() => setSponsorOpen(false)}
        returnFocusTo={sponsorTriggerRef}
      />
      <LegalOverlay
        open={legalOpen}
        onClose={() => setLegalOpen(false)}
        returnFocusTo={legalTriggerRef}
      />
      <AboutOverlay
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        returnFocusTo={aboutTriggerRef}
      />
    </div>
  );
}

/**
 * The rest of the archive. It loads as the reader approaches the end, and the button is
 * the same action for anyone who would rather ask: no card count appears in the markup
 * before it is reached.
 */
function More({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onMore();
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [onMore]);

  return (
    <div
      ref={ref}
      className="mx-auto mt-4 flex max-w-[760px] items-center justify-between gap-4 px-4 pb-32 text-xs"
    >
      <span className="tabular-nums">
        {shown} of {total}
      </span>
      <button onClick={onMore} className={PILL}>
        show {Math.min(PAGE_SIZE, total - shown)} more
      </button>
    </div>
  );
}

function Empty({
  title,
  body,
  actions,
}: {
  title: string;
  body: string;
  actions?: { label: string; onClick: () => void }[];
}) {
  return (
    <div className="mx-auto mt-16 max-w-[420px] pb-32 text-center">
      <p className="text-foreground">{title}</p>
      <p className="mt-2 text-sm">{body}</p>
      {actions?.length ? (
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {actions.map((action) => (
            <button
              key={action.label}
              onClick={action.onClick}
              className="cursor-pointer rounded-md bg-muted px-3 py-1.5 text-xs text-foreground transition hover:opacity-90"
            >
              {action.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
