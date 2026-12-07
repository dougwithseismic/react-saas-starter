/*
 * The Reviews block's "Reviews of" (PRD 129), in the editor's panel: this
 * page's own product or course, the community, or one product or course
 * picked from what's on sale and published. One that's gone since stays
 * listed, marked, so the choice isn't lost silently.
 */
import {
  type ReviewTarget,
  reviewKindLabels,
  reviewsBlockOf,
} from "@repo/contracts";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { reviewTargetsOptions } from "./queries";

const current = "current";

export function ReviewedSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  /** `current`, `community`, `product:<id>` or `course:<id>`. */
  value: string | undefined;
  onChange: (of: string) => void;
}) {
  const targets = useQuery(reviewTargetsOptions);
  const list = targets.data?.targets ?? [];
  const chosen = value || current;
  const known =
    chosen === current ||
    chosen === "community" ||
    list.some((target) => reviewsBlockOf(target) === chosen);
  const group = (kind: ReviewTarget["kind"]) =>
    list.filter((target) => target.kind === kind);
  return (
    <Select value={chosen} onValueChange={onChange}>
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={current}>This page's product or course</SelectItem>
        <SelectItem value="community">The community</SelectItem>
        {!known && targets.isSuccess && (
          <SelectItem value={chosen}>Not on sale or published now</SelectItem>
        )}
        {!known && !targets.isSuccess && (
          <SelectItem value={chosen}>
            {targets.isError ? "Couldn't load the list" : "Loading…"}
          </SelectItem>
        )}
        {(["product", "course"] as const).map((kind) => {
          const items = group(kind);
          if (!items.length) return null;
          return (
            <SelectGroup key={kind}>
              <SelectLabel>{reviewKindLabels[kind]}s</SelectLabel>
              {items.map((target) => (
                <SelectItem key={target.id} value={reviewsBlockOf(target)}>
                  {target.title}
                </SelectItem>
              ))}
            </SelectGroup>
          );
        })}
      </SelectContent>
    </Select>
  );
}
