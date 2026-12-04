/*
 * How your page-editor blocks look (PRD 105, part C2): one React component
 * per block in packages/contracts/src/app/blocks.ts, under its name. Each
 * gets the block's props as its schema reads them, defaults filled in, and
 * renders on the server and in the browser inside a section the editor
 * can select, move and space. Use the site's classes (site-wrap, t-h2,
 * t-body) and colours (var(--paper), var(--muted)) to match the template.
 * This file is yours: the quote is the starter's example, to change or
 * delete with its block.
 */
import type { AppBlockPropsOf } from "@repo/contracts";
import { Star } from "lucide-react";
import type { AppBlockViews } from "../features/app-blocks/block";

function Quote({
  quote,
  name,
  role,
  photo,
  tone,
  rating,
}: AppBlockPropsOf<"app_quote">) {
  const dark = tone === "dark";
  return (
    <figure
      className="py-24"
      style={{
        background: dark ? "#111111" : "var(--paper)",
        color: dark ? "#ffffff" : "#111111",
      }}
    >
      <div className="site-wrap grid max-w-[880px] gap-8">
        {rating > 0 && (
          <p
            className="flex gap-1"
            role="img"
            aria-label={`${rating} out of 5 stars`}
          >
            {Array.from({ length: rating }, (_, index) => (
              <Star
                // biome-ignore lint/suspicious/noArrayIndexKey: identical stars
                key={index}
                size={20}
                fill="currentColor"
                strokeWidth={0}
              />
            ))}
          </p>
        )}
        <blockquote className="t-h3 whitespace-pre-line">{quote}</blockquote>
        <figcaption className="flex items-center gap-4">
          {photo && (
            <img
              src={photo}
              alt=""
              className="size-12 rounded-full object-cover"
              loading="lazy"
            />
          )}
          <span className="grid">
            <span className="t-body font-semibold">{name}</span>
            {role && (
              <span
                className="t-sm"
                style={{ color: dark ? "var(--light-text)" : "var(--muted)" }}
              >
                {role}
              </span>
            )}
          </span>
        </figcaption>
      </div>
    </figure>
  );
}

export const appBlockViews: AppBlockViews = {
  app_quote: Quote,
};
