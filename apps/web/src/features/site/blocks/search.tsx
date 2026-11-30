/*
 * The Search block (PRD 80, part F): a heading over a search field that
 * opens site search, for a help centre or a 404 page. The field is a button:
 * the dialog does the searching, with ⌘K and "/" while the block is on the page.
 */
import { Search } from "lucide-react";
import { EText, Reveal } from "../kit/editable";
import { defineBlock, Kicker } from "../kit/ui";
import { useSearchEntry, useSearchShortcut } from "../search/dialog";
import { cx, PAD_Y, Section, WRAP } from "./pages/shared";

export type SiteSearchProps = {
  tone?: "light" | "dark";
  kicker?: string;
  title?: string;
  text?: string;
  /** The words in the field before anything's typed. */
  placeholder?: string;
};

function SiteSearchView({
  tone = "light",
  placeholder = "Search the site",
}: SiteSearchProps) {
  const { open, dialog } = useSearchEntry();
  const shortcut = useSearchShortcut();
  const dark = tone === "dark";
  return (
    <Section style={{ background: dark ? "var(--deep)" : "var(--paper)" }}>
      <div className={cx(WRAP, PAD_Y)}>
        <Reveal className="mx-auto flex max-w-[720px] flex-col items-center gap-4 text-center">
          <Kicker path="kicker" tone={dark ? "light" : "dark"} />
          <EText
            path="title"
            as="h2"
            multiline
            className="t-h3"
            style={{ color: dark ? "#fff" : "var(--ink-2)" }}
          />
          <EText
            path="text"
            as="p"
            multiline
            className="t-lg"
            style={{ color: dark ? "var(--fog)" : "var(--muted)" }}
          />
          <button
            type="button"
            className="search-block-field mt-4"
            data-tone={tone}
            aria-haspopup="dialog"
            onClick={open}
          >
            <Search size={20} aria-hidden="true" />
            <span>{placeholder}</span>
            {shortcut && <kbd>{shortcut}</kbd>}
          </button>
        </Reveal>
      </div>
      {dialog}
    </Section>
  );
}

export const SiteSearch = defineBlock(SiteSearchView, {
  label: "Search",
  fields: [
    {
      type: "choice",
      key: "tone",
      label: "Colour",
      options: [
        ["light", "Light"],
        ["dark", "Dark"],
      ],
    },
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "text", key: "placeholder", label: "Field text" },
  ],
});
