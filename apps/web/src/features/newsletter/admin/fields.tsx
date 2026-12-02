/*
 * The post editor's own fields (PRD 100, part A): the cover from the media
 * library, the paywall break's lock (PRD 94's rules and paywalls), the
 * authors from the answers library, and who a send goes to, with the exact
 * count for the segment as it's set.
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
  segmentAudienceLabels,
  segmentAudiences,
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
              {accessRuleKinds.map((each) => (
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
  const full = segment.topics.length >= 20;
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
              paid · {count(audience.data.excluded)} left out (suppressed, or
              other topics)
            </span>
          </>
        )}
      </div>
    </div>
  );
}
