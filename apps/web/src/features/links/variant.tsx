/*
 * The Variant field (PRD 149): where a destination is a page of the site
 * with a test on it (in any state but completed), which variant it opens.
 * "Whatever the test shows" leaves it to the test; a variant pins it, and
 * the people it sends are kept out of the test's results. A pin whose test
 * has ended (or whose variant is gone) stays listed so it can be changed.
 */
import {
  type LinkDestinationList,
  type LinkPageTest,
  type LinkPin,
  type LinkPinProblem,
  linkPageSlug,
  linkPinProblemText,
  samePage,
} from "@repo/contracts";
import {
  cn,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { linkDestinationsOptions } from "./queries";

const leaveIt = "test";
const optionOf = (pin: LinkPin | null) =>
  pin ? `${pin.experimentId}|${pin.variantKey}` : leaveIt;

/** A destination's pin once it changes: kept only while it opens the same page. */
export const pinAfter = (
  pin: LinkPin | null,
  from: string,
  to: string,
): LinkPin | null => (pin && samePage(from, to) ? pin : null);

/** Each page's tests by slug, worked out once per destinations list. */
const testsBySlug = (list: LinkDestinationList) => {
  const bySlug = new Map<string, LinkPageTest[]>();
  for (const each of list.destinations) {
    const slug = each.tests?.length ? linkPageSlug(each.path) : null;
    if (slug !== null && !bySlug.has(slug)) bySlug.set(slug, each.tests ?? []);
  }
  return bySlug;
};

/** The tests a pin can name on a destination's page; none elsewhere. */
export function usePageTests(destination: string) {
  const slug = destination ? linkPageSlug(destination) : null;
  const tests = useQuery({
    ...linkDestinationsOptions,
    enabled: slug !== null,
    select: testsBySlug,
  });
  return (slug !== null && tests.data?.get(slug)) || [];
}

export function VariantSelect({
  id,
  destination,
  pin,
  onChange,
  disabled,
  label = "Variant",
  problem,
  compact,
}: {
  id?: string;
  destination: string;
  pin: LinkPin | null;
  onChange: (pin: LinkPin | null) => void;
  disabled?: boolean;
  /** What the field is called, for screen readers when compact. */
  label?: string;
  /** Why the saved pin no longer opens its variant, if the server says so. */
  problem?: LinkPinProblem | null;
  /** Without the visible label and hint: under a rotation arm. */
  compact?: boolean;
}) {
  const ownId = useId();
  const fieldId = id ?? ownId;
  const tests = usePageTests(destination);
  if (tests.length === 0 && !pin) return null;
  const known = tests.some(
    (test) =>
      test.id === pin?.experimentId &&
      test.variants.some((variant) => variant.key === pin.variantKey),
  );
  const stale = pin !== null && (!known || Boolean(problem));
  const hint = stale
    ? `${linkPinProblemText[problem ?? "ended"]}.`
    : pin
      ? "Everyone this sends sees this variant. They're left out of the test's results and shown apart."
      : "Each person gets the variant the test picks; the test's results show how this link's people did.";
  const select = (
    <Select
      value={optionOf(pin)}
      disabled={disabled}
      onValueChange={(value) => {
        if (value === leaveIt) return onChange(null);
        const [experimentId = "", variantKey = ""] = value.split("|");
        onChange({ experimentId, variantKey });
      }}
    >
      <SelectTrigger
        id={fieldId}
        aria-label={compact ? label : undefined}
        aria-describedby={compact ? undefined : `${fieldId}-hint`}
        data-variant-select=""
        className={cn(stale && "ring-1 ring-(--fr-warning)")}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={leaveIt}>Whatever the test shows</SelectItem>
        {pin && !known && (
          <SelectItem value={optionOf(pin)}>
            Variant {pin.variantKey.toUpperCase()} of an ended test
          </SelectItem>
        )}
        {tests.map((test) => (
          <SelectGroup key={test.id}>
            <SelectLabel>
              {test.name}
              {test.status === "running" ? "" : ` (${test.status})`}
            </SelectLabel>
            {test.variants.map((variant) => (
              <SelectItem
                key={variant.key}
                value={optionOf({
                  experimentId: test.id,
                  variantKey: variant.key,
                })}
              >
                {variant.key.toUpperCase()} · {variant.name}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
  if (compact)
    return (
      <span className="grid gap-1">
        {select}
        {stale && <span className="text-(--fr-text-muted)">{hint}</span>}
      </span>
    );
  return (
    <div className="grid gap-1.5">
      <label htmlFor={fieldId} className="text-foreground">
        {label}
      </label>
      {select}
      <span id={`${fieldId}-hint`} className="text-(--fr-text-muted)">
        {hint}
      </span>
    </div>
  );
}
