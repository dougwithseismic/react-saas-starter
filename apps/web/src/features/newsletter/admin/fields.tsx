/*
 * The post editor's own fields (PRD 100, part A): the cover from the media
 * library, the paywall break's lock (PRD 94's rules and paywalls), the
 * authors from the answers library, and who a send goes to, with the exact
 * count for the segment as it's set. Part B adds the subject line test.
 */
import {
  type AccessRuleKind,
  type AdminAuthor,
  type AdminTopic,
  accessRuleKind,
  accessRuleKindLabels,
  accessRuleKinds,
  accessRuleOf,
  breakCallToAction,
  newsletterLimits,
  type PostAccess,
  type PostCover,
  ruleSentence,
  type Segment,
  type SegmentAudience,
  type SubjectTest,
  segmentAudienceLabels,
  segmentAudiences,
  subjectTestLimits,
} from "@repo/contracts";
import {
  Button,
  CheckboxField,
  Field,
  Input,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Images, X } from "lucide-react";
import { useId, useState } from "react";
import { segmentListOptions } from "../../automations/queries";
import { MediaPicker } from "../../media/picker";
import { PaywallSelect, RuleFields } from "../../paywalls/access";
import { postAudienceOptions } from "../queries";
import { count, GroupField, people, useSettled } from "./shared";

/** The cover: an image's address, typed or chosen, and its alt text. */
export function CoverField({
  value,
  onChange,
  disabled,
  error,
}: {
  value: PostCover | null;
  onChange: (cover: PostCover | null) => void;
  disabled?: boolean;
  error?: string | null;
}) {
  const ids = { src: useId(), alt: useId() };
  const [picking, setPicking] = useState(false);
  const src = value?.src ?? "";
  const alt = value?.alt ?? "";
  const shown = src.trim();
  return (
    <div className="grid gap-3">
      <Field
        label="Cover image"
        htmlFor={ids.src}
        optional
        hint="Shown above the title on the web and in the email, and when the post is shared."
        error={error}
        labelAction={
          !disabled && (
            <Button size="sm" variant="ghost" onClick={() => setPicking(true)}>
              <Images />
              Choose from library
            </Button>
          )
        }
      >
        <span className="flex items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md border border-(--fr-card-border) bg-muted">
            {shown && (
              <img src={shown} alt="" className="size-full object-cover" />
            )}
          </span>
          <Input
            id={ids.src}
            value={src}
            disabled={disabled}
            maxLength={1000}
            placeholder="https://… or /image.webp"
            aria-invalid={!!error || undefined}
            onChange={(event) =>
              onChange(
                event.target.value || alt
                  ? { src: event.target.value, alt }
                  : null,
              )
            }
          />
          {value && !disabled && (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Remove the cover image"
              onClick={() => onChange(null)}
            >
              <X />
            </Button>
          )}
        </span>
      </Field>
      {value && (
        <Field
          label="Alt text"
          htmlFor={ids.alt}
          hint="What the image shows, for people who can't see it and for inboxes that block images."
        >
          <Input
            id={ids.alt}
            value={alt}
            disabled={disabled}
            maxLength={300}
            onChange={(event) => onChange({ src, alt: event.target.value })}
          />
        </Field>
      )}
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        kind="image"
        onPick={(asset) => onChange({ src: asset.url, alt: asset.alt || alt })}
      />
    </div>
  );
}

/**
 * The paywall break's lock: who reads below the line, and the paywall the
 * rest meet on the web. In email, readers without access get the break's
 * call to action instead.
 */
export function LockPicker({
  access,
  onChange,
  error,
}: {
  access: PostAccess;
  onChange: (access: PostAccess) => void;
  error?: string | null;
}) {
  const ids = { kind: useId(), paywall: useId() };
  const kind = accessRuleKind(access.rule);
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Who reads below the line" htmlFor={ids.kind}>
          <Select
            value={kind}
            onValueChange={(next) =>
              onChange({
                ...access,
                rule: accessRuleOf(next as AccessRuleKind, access.rule),
              })
            }
          >
            <SelectTrigger id={ids.kind}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {accessRuleKinds
                // A send can't tell who bought what (PRD 94, part C), so
                // a post isn't locked to buyers.
                .filter((each) => each !== "products" || kind === "products")
                .map((each) => (
                  <SelectItem key={each} value={each}>
                    {accessRuleKindLabels[each]}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Paywall on the web" htmlFor={ids.paywall}>
          <PaywallSelect
            id={ids.paywall}
            value={access.paywall}
            onChange={(paywall) => onChange({ ...access, paywall })}
            rule={access.rule}
          />
        </Field>
      </div>
      <RuleFields
        rule={access.rule}
        onChange={(rule) => onChange({ ...access, rule })}
      />
      {error ? (
        <p role="alert" className="text-[11px] text-destructive">
          {error}
        </p>
      ) : (
        <p className="text-muted-foreground leading-[1.5]">
          {ruleSentence(access.rule)} Everyone else sees the paywall in its
          place on the web, and “{breakCallToAction(access.rule)}” in their
          email. The words below the line never reach them.
        </p>
      )}
    </div>
  );
}

/** The post's authors, from the answers library's people. */
export function AuthorsPicker({
  authors,
  value,
  onChange,
}: {
  authors: AdminAuthor[] | undefined;
  value: string[];
  onChange: (authorIds: string[]) => void;
}) {
  if (!authors) return <p className="text-muted-foreground">Loading…</p>;
  if (!authors.length)
    return (
      <p className="text-muted-foreground">
        No authors yet.{" "}
        <Link
          to="/admin/answers"
          search={{ tab: "authors" }}
          className="font-[550]"
        >
          Add one in Answers
        </Link>
        , then pick them here.
      </p>
    );
  const full = value.length >= newsletterLimits.authors;
  return (
    <div className="grid max-h-48 gap-2 overflow-y-auto">
      {authors.map((author) => {
        const on = value.includes(author.id);
        return (
          <CheckboxField
            key={author.id}
            label={author.name}
            description={author.role || undefined}
            checked={on}
            disabled={!on && full}
            onCheckedChange={(checked) =>
              onChange(
                checked === true
                  ? [...value, author.id]
                  : value.filter((id) => id !== author.id),
              )
            }
          />
        );
      })}
    </div>
  );
}

/**
 * Who a send goes to: everyone, free or paid subscribers (by the post's
 * lock), narrowed to topics they chose; with the exact count for the
 * segment as it's set, before it's saved.
 */
export function SegmentFields({
  postId,
  segment,
  onChange,
  topics,
}: {
  postId: string;
  segment: Segment;
  onChange: (segment: Segment) => void;
  topics: AdminTopic[] | undefined;
}) {
  const settled = useSettled(segment);
  const audience = useQuery(postAudienceOptions(postId, settled));
  // Saved segments of people (PRD 123, part B) narrow it further.
  const saved = useQuery(segmentListOptions);
  const segments = saved.data?.segments ?? [];
  const full = segment.topics.length >= 20;
  const segmentId = useId();
  return (
    <div className="grid gap-4">
      <GroupField
        label="Subscribers"
        hint="Paid means members whose plan passes the post's lock (any paid plan when it has no paywall break). Free is everyone else."
      >
        <Segmented
          type="single"
          aria-label="Subscribers"
          value={segment.audience}
          onValueChange={(value) =>
            value &&
            onChange({ ...segment, audience: value as SegmentAudience })
          }
        >
          {segmentAudiences.map((each) => (
            <SegmentedItem key={each} value={each}>
              {segmentAudienceLabels[each].replace(" subscribers", "")}
            </SegmentedItem>
          ))}
        </Segmented>
      </GroupField>
      <GroupField
        label="Only these topics"
        hint="Leave them all clear to send to everyone. Subscribers who chose no topics get every post."
      >
        {!topics ? (
          <p className="text-muted-foreground">Loading…</p>
        ) : topics.length === 0 ? (
          <p className="text-muted-foreground">
            No topics yet. Subscribers choose from the topics you make in
            Answers.
          </p>
        ) : (
          <div className="grid max-h-48 gap-2 overflow-y-auto">
            {topics.map((topic) => {
              const on = segment.topics.includes(topic.id);
              return (
                <CheckboxField
                  key={topic.id}
                  label={topic.name}
                  checked={on}
                  disabled={!on && full}
                  onCheckedChange={(checked) =>
                    onChange({
                      ...segment,
                      topics:
                        checked === true
                          ? [...segment.topics, topic.id]
                          : segment.topics.filter((id) => id !== topic.id),
                    })
                  }
                />
              );
            })}
          </div>
        )}
      </GroupField>
      <Field
        label="Only people in a segment"
        htmlFor={segmentId}
        hint={
          <>
            Its rules (plan, tags, purchases) are read when the post sends.{" "}
            <Link
              to="/admin/automations/segments"
              className="underline underline-offset-2"
            >
              {segments.length ? "Edit segments" : "Make a segment"}
            </Link>
          </>
        }
      >
        <Select
          value={segment.segmentId ?? "__none__"}
          onValueChange={(value) =>
            onChange({
              ...segment,
              segmentId: value === "__none__" ? null : value,
            })
          }
        >
          <SelectTrigger id={segmentId} className="w-full min-w-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">No segment: everyone above</SelectItem>
            {segments.map((each) => (
              <SelectItem key={each.id} value={each.id}>
                {each.name}
              </SelectItem>
            ))}
            {segment.segmentId &&
              saved.isSuccess &&
              !segments.some((each) => each.id === segment.segmentId) && (
                <SelectItem value={segment.segmentId}>
                  A segment that's gone
                </SelectItem>
              )}
          </SelectContent>
        </Select>
      </Field>
      <div
        className="grid gap-0.5 rounded-md bg-(--fr-input) px-3 py-2.5"
        aria-live="polite"
      >
        {audience.isError ? (
          <span className="text-destructive">{audience.error.message}</span>
        ) : !audience.data ? (
          <span className="text-muted-foreground">Counting…</span>
        ) : (
          <>
            <span className="font-[550] text-foreground">
              Goes to {people(audience.data.total)} now
            </span>
            <span className="text-muted-foreground">
              {count(audience.data.free)} free · {count(audience.data.paid)}{" "}
              paid · {count(audience.data.excluded)} left out (suppressed, other
              topics{segment.segmentId ? ", or not in the segment" : ""})
            </span>
          </>
        )}
      </div>
    </div>
  );
}

type Limits = { min: number; max: number };

/** A whole number typed into a field, kept within its limits. */
const within = (typed: string, limits: Limits) =>
  Math.max(limits.min, Math.min(limits.max, Math.trunc(Number(typed) || 0)));

/**
 * A whole number field. What's typed stays as typed, so 30 can be typed
 * where the least is 10; a number in range is kept as it's typed, and one
 * out of range is brought into it on leaving the field.
 */
function WholeNumberInput({
  id,
  value,
  limits,
  disabled,
  onChange,
}: {
  id: string;
  value: number;
  limits: Limits;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Input
      id={id}
      type="number"
      inputMode="numeric"
      min={limits.min}
      max={limits.max}
      value={typed ?? String(value)}
      disabled={disabled}
      onChange={(event) => {
        const next = event.target.value;
        setTyped(next);
        const number = Number(next);
        if (
          next !== "" &&
          Number.isInteger(number) &&
          number >= limits.min &&
          number <= limits.max
        )
          onChange(number);
      }}
      onBlur={() => {
        if (typed === null) return;
        onChange(within(typed, limits));
        setTyped(null);
      }}
    />
  );
}

/**
 * A subject line test (part B): the second subject, the share of the list
 * both go to, and how long before the one more people clicked goes to the
 * rest. Opens never decide it.
 */
export function SubjectTestFields({
  test,
  subjectB,
  first,
  onChange,
  disabled,
  error,
}: {
  test: SubjectTest | null;
  subjectB: string;
  /** The first subject as it sends: the subject, or the title. */
  first: string;
  onChange: (next: {
    subjectTest?: SubjectTest | null;
    subjectB?: string;
  }) => void;
  disabled?: boolean;
  error?: string | null;
}) {
  const ids = { subject: useId(), sample: useId(), wait: useId() };
  const { sample, waitHours } = subjectTestLimits;
  return (
    <div className="grid gap-3">
      <CheckboxField
        label="Test two subject lines"
        description="Each goes to part of the list; the one more people click goes to everyone else."
        checked={test !== null}
        disabled={disabled}
        onCheckedChange={(checked) =>
          onChange({
            subjectTest:
              checked === true
                ? { sample: sample.default, waitHours: waitHours.default }
                : null,
          })
        }
      />
      {test && (
        <div className="grid gap-3 rounded-md bg-(--fr-input) px-3 py-3">
          <Field
            label="Second subject"
            htmlFor={ids.subject}
            hint={`${subjectB.length} / ${newsletterLimits.subject}. The first is “${first || "the title"}”.`}
            error={error}
          >
            <Input
              id={ids.subject}
              value={subjectB}
              maxLength={newsletterLimits.subject}
              disabled={disabled}
              onChange={(event) => onChange({ subjectB: event.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Test on"
              htmlFor={ids.sample}
              hint={`% of the list, ${sample.min} to ${sample.max}`}
            >
              <WholeNumberInput
                id={ids.sample}
                value={test.sample}
                limits={sample}
                disabled={disabled}
                onChange={(next) =>
                  onChange({ subjectTest: { ...test, sample: next } })
                }
              />
            </Field>
            <Field
              label="Pick the winner after"
              htmlFor={ids.wait}
              hint={`Hours, ${waitHours.min} to ${waitHours.max}`}
            >
              <WholeNumberInput
                id={ids.wait}
                value={test.waitHours}
                limits={waitHours}
                disabled={disabled}
                onChange={(next) =>
                  onChange({ subjectTest: { ...test, waitHours: next } })
                }
              />
            </Field>
          </div>
          <p className="text-muted-foreground leading-[1.5]">
            Each subject goes to {test.sample / 2}% of the list. After{" "}
            {test.waitHours} {test.waitHours === 1 ? "hour" : "hours"}, the one
            more people clicked goes to the other {100 - test.sample}%; a tie
            sends the first. A list too small to split gets the first subject.
          </p>
        </div>
      )}
    </div>
  );
}
