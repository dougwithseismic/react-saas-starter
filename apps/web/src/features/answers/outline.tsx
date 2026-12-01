/*
 * "On this page": the headings of a Markdown body as anchor links, with the
 * one being read marked. Answers and the site's Article block share it.
 */
import type { OutlineItem } from "@repo/contracts";
import { memo, useEffect, useState } from "react";

/**
 * The section being read, for "On this page": the last heading that has
 * scrolled above a line just under the site header. Checked on scroll, so a
 * fast scroll or a jump to an anchor lands on the right one.
 */
function useCurrentSection(ids: string) {
  const [current, setCurrent] = useState<string | undefined>();
  useEffect(() => {
    const headings = ids
      .split(" ")
      .map((id) => document.getElementById(id))
      .filter((element): element is HTMLElement => element !== null);
    if (headings.length === 0) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      let reading = headings[0];
      for (const heading of headings)
        if (heading.getBoundingClientRect().top <= 140) reading = heading;
      setCurrent(reading?.id);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [ids]);
  return current;
}

type Props = {
  items: OutlineItem[];
  /** Without its own heading (inside a fold that names it). */
  bare?: boolean;
};

/** The same headings, in the same order: the page editor's canvas makes a new list each pause. */
const sameItems = (a: Props, b: Props) =>
  a.bare === b.bare &&
  a.items.length === b.items.length &&
  a.items.every(
    (item, index) =>
      item.id === b.items[index]?.id &&
      item.text === b.items[index]?.text &&
      item.depth === b.items[index]?.depth,
  );

export const OnThisPage = memo(function OnThisPage({
  items,
  bare = false,
}: Props) {
  const current = useCurrentSection(items.map((item) => item.id).join(" "));
  return (
    <nav aria-label="On this page" className="answers-toc">
      {!bare && (
        <p className="site-kicker t-sm mb-4" style={{ color: "var(--muted)" }}>
          On this page
        </p>
      )}
      <ul className="t-sm">
        {items.map((item) => (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              data-depth={item.depth}
              data-current={current === item.id || undefined}
            >
              {item.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}, sameItems);
