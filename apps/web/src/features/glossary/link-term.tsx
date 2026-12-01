/*
 * Choosing a published glossary term (PRD 96) by its address, for the site
 * editor. Markdown fields link to terms from their link box (PRD 97).
 */
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { glossaryLinksOptions } from "./queries";

/**
 * A published term by its address, for the site editor: a link's "A
 * glossary term" and the Glossary block's picked terms. A term that isn't
 * live any more stays listed, marked, so the choice isn't lost silently.
 */
export function TermSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  /** The term's slug. */
  value: string | undefined;
  onChange: (slug: string) => void;
}) {
  const terms = useQuery(glossaryLinksOptions);
  const list = terms.data?.terms ?? [];
  const gone = Boolean(
    value && terms.isSuccess && !list.some((term) => term.slug === value),
  );
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger aria-label={label}>
        <SelectValue
          placeholder={
            terms.isPending
              ? "Loading…"
              : list.length
                ? "Choose a term"
                : "No published terms yet"
          }
        />
      </SelectTrigger>
      <SelectContent>
        {gone && value && (
          <SelectItem value={value}>Not published: {value}</SelectItem>
        )}
        {list.map((term) => (
          <SelectItem key={term.id} value={term.slug}>
            {term.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
