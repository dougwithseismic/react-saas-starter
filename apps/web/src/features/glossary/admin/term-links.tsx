/*
 * Glossary links' off switches (PRD 96), the same wherever text links terms:
 * an answer, a term's explanation and a site page (Page settings → SEO).
 * The switch turns automatic links off there; the list holds the terms
 * someone chose "Don't link this term here" for, each one to put back.
 */
import { PanelSection, Switch } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useId } from "react";
import { glossaryLinksOptions } from "../queries";

export function TermLinkSettings({
  what,
  on,
  skips,
  update,
  section = true,
}: {
  /** "answer", "page": what the copy calls it. */
  what: string;
  /** Automatic term links on, or not offered (a term's own page). */
  on: boolean | null;
  skips: string[];
  update: (on: boolean, skips: string[]) => void;
  /** In its own panel section, or bare inside another. */
  section?: boolean;
}) {
  const id = useId();
  const terms = useQuery(glossaryLinksOptions).data?.terms ?? [];
  const name = (termId: string) =>
    terms.find((term) => term.id === termId)?.name ?? "A term no longer live";
  const body = (
    <div className="grid gap-2.5 pl-1.25" data-testid="term-link-settings">
      <p className="text-muted-foreground leading-[1.5]">
        {on === false
          ? `Glossary terms aren't linked in this ${what}. Links you write to a term still show its definition card.`
          : `The first mention of each published term links to its definition, at most ten a page. Hover a link in the preview for "Don't link this term here".`}
      </p>
      {skips.length > 0 && on !== false && (
        <div className="grid gap-1.5">
          <span className="text-label" id={id}>
            Not linked here
          </span>
          <ul className="flex flex-wrap gap-1.5" aria-labelledby={id}>
            {skips.map((termId) => (
              <li
                key={termId}
                className="flex h-6.5 items-center gap-1 rounded-md bg-muted pr-1 pl-2 text-foreground"
              >
                {name(termId)}
                <button
                  type="button"
                  aria-label={`Link ${name(termId)} here again`}
                  onClick={() =>
                    update(
                      on ?? true,
                      skips.filter((item) => item !== termId),
                    )
                  }
                  className="flex size-4.5 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
  const toggle =
    on === null ? undefined : (
      <span className="flex items-center gap-2 pr-1.25 text-muted-foreground">
        Link terms
        <Switch
          aria-label="Link glossary terms automatically"
          checked={on}
          onCheckedChange={(checked) => update(checked, skips)}
        />
      </span>
    );
  if (!section)
    return (
      <div className="grid gap-1.5">
        {on !== null && (
          <span className="flex items-center justify-between gap-2 pl-1.25">
            <label htmlFor={`${id}-switch`} className="text-label">
              Link glossary terms
            </label>
            <Switch
              id={`${id}-switch`}
              checked={on}
              onCheckedChange={(checked) => update(checked, skips)}
            />
          </span>
        )}
        {body}
      </div>
    );
  return (
    <PanelSection title="Glossary links" action={toggle}>
      {body}
    </PanelSection>
  );
}
