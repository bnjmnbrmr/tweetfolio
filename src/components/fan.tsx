import type { CSSProperties, KeyboardEvent } from "react";

import { AD_LABEL, AdLabel } from "@/components/ad-label";
import { Img } from "@/components/media";
import { track } from "@/lib/analytics";
import { CENTER_TILE, FAN_TILES, type HeroItem } from "@/lib/hero";

type FanTile = (typeof FAN_TILES)[number];

/** Stand-ins for tiles the archive has nothing to put in yet. */
const PLACEHOLDER = [
  "linear-gradient(135deg, oklch(0.45 0.2 260), oklch(0.3 0.15 265))",
  "linear-gradient(135deg, oklch(0.3 0 0), oklch(0.15 0 0))",
  "radial-gradient(circle at 50% 50%, oklch(0.75 0 0), oklch(0.18 0 0) 45%)",
  "linear-gradient(135deg, oklch(0.42 0.05 70), oklch(0.3 0.04 60))",
  "linear-gradient(135deg, oklch(0.25 0 0), oklch(0.5 0.08 230))",
];

/** The design's own stage, from which every offset in FAN_TILES is measured. */
const STAGE_W = 612;

/** The tile the fan is built around: every other tile is laid out at this size and scaled down. */
const FOCUS = FAN_TILES[CENTER_TILE];

/** Where a slot sits, as a transform on the focus box: move, tilt, scale. All percentages are of
 *  the tile's own box, which is why the geometry in FAN_TILES stays the one source of the shape. */
function slotTransform(s: FanTile): { transform: string; scale: number } {
  const scale = s.w / FOCUS.w;
  const dx = -50 + (s.x / FOCUS.w) * 100;
  const dy = ((s.y + s.h / 2 - FOCUS.h / 2) / FOCUS.h) * 100;
  return { transform: `translate(${dx}%, ${dy}%) rotate(${s.r}deg) scale(${scale})`, scale };
}

/**
 * The fan of pictures at the top. buildHero hands over one entry per tile, left to right, already
 * chosen — a random draw of posts, the curator's featured picks, and any sponsor pinned into the
 * middle — and a hole in that list is drawn as a placeholder.
 *
 * The arrangement is the page's, and it holds still. The only thing the pointer changes is the tile
 * it is on: that one lifts, so the reader can tell what the link is before opening it. Nothing
 * swaps places, because a hero that rearranges itself under a passing cursor reads as restless and
 * makes a picture hard to look at — the reader came to look at a picture.
 *
 * The keyboard gets the same lift by taking focus, and the arrow keys walk the row, so a tile can be
 * reached and opened without a mouse.
 */
export function Fan({ items = [] }: { items: (HeroItem | undefined)[] }) {
  /** Arrow keys walk the row of tiles, which is also how the caret moves through the fan. */
  const walkOnArrow = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const row = [
      ...(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>("a.fan-tile") ?? []),
    ];
    const next = row[row.indexOf(event.currentTarget) + (event.key === "ArrowRight" ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    next.focus();
  };

  return (
    // The clip sits a little outside the stage: the tilted tiles must not widen the page, but their
    // corners have to fit, and a tile that lifts has to leave the box at the top.
    <div className="relative mx-auto w-full max-w-[628px] overflow-x-clip">
      <div className="relative mx-auto aspect-[612/146] w-[calc(100%-16px)] max-w-[612px] [perspective:800px]">
        {FAN_TILES.map((s, slot) => {
          const item = items[slot];
          const centered = slot === CENTER_TILE;
          const { transform, scale } = slotTransform(s);
          // The stacking order travels as a variable, not as an inline z-index: an inline value
          // would outrank the rule that lifts a tile over its neighbours.
          const style = {
            left: "50%",
            top: 0,
            width: `${(FOCUS.w / STAGE_W) * 100}%`,
            "--fan-z": s.z,
            transform,
          } as CSSProperties;
          const cls =
            "fan-tile absolute aspect-[16/9] overflow-hidden rounded-[6px] border-[3px] border-card bg-card shadow-[var(--shadow-card)] sm:border-[5px] hover:-translate-y-3 focus-visible:-translate-y-3";
          return item ? (
            <a
              key={item.key}
              href={item.href}
              target="_blank"
              rel="noreferrer"
              aria-label={
                item.kind === "sponsor"
                  ? `${item.label} — ${AD_LABEL}`
                  : item.label || "Open this post on X"
              }
              onClick={
                item.kind === "sponsor"
                  ? () => track("sponsor_click", { name: item.label, slot: "hero" })
                  : undefined
              }
              onKeyDown={walkOnArrow}
              className={cls}
              style={style}
              {...(centered ? { "data-center": "" } : {})}
            >
              {/* A card fills the tile; a mark sits on the site's ground with room around it, so a
                  sponsor without a card reads as deliberate rather than as a cropped square. */}
              <Img
                src={item.image}
                srcSet={item.srcSet}
                sizes={`(min-width: 640px) ${s.w}px, ${Math.round((s.w / STAGE_W) * 100)}vw`}
                alt=""
                className={
                  item.mark
                    ? "h-full w-full bg-[#1b1b1b] object-contain p-4 sm:p-8"
                    : "h-full w-full object-cover"
                }
                fetchPriority="high"
              />
              {item.kind === "sponsor" ? (
                // The label keeps its size while the tile scales: it is the disclosure, and it has
                // to stay as legible on a card drawn at 57% as on the one in the middle.
                <AdLabel
                  onImage
                  corner="right"
                  style={{ transform: `scale(${1 / scale})`, transformOrigin: "top right" }}
                />
              ) : null}
            </a>
          ) : (
            <div
              key={`empty-${slot}`}
              className={cls}
              style={style}
              {...(centered ? { "data-center": "" } : {})}
            >
              <div
                className="h-full w-full"
                style={{ background: PLACEHOLDER[slot % PLACEHOLDER.length] }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
