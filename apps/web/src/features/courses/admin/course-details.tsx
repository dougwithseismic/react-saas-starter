/*
 * A course in Admin → Courses (PRD 99, part A), in tabs, each at its
 * own address (?tab=):
 *
 * - Outline: modules and their lessons as a tree. Drag a lesson (or use
 *   its menu) to reorder, rename and set free previews inline, and add a
 *   lesson, which makes its page and opens it in the editor.
 * - Details: title, address, summary, cover, teacher, outcomes, FAQ, the
 *   completion screen's certificate and next step, and search.
 * - Access: free, free with email, plans or a feature; and selling it
 *   alone in the store at a price (PRD 99, part C1).
 * - Students (part B1): who's enrolled, their cohort and progress, and
 *   the course's cohorts.
 * - Analytics (part B2): the completion funnel, the lesson most people
 *   stop at, certificates given and what the course brought in.
 *
 * Part B1 adds, in the outline's menus, when a module or lesson opens and
 * how a lesson is completed (its tick, or passing a quiz).
 *
 * Every write goes to the server, which checks the role and audits it.
 */
import {
  type AdminCourse,
  type CourseFaq,
  type CourseInput,
  courseInputSchema,
  courseLimits,
} from "@repo/contracts";
import {
  Alert,
  Button,
  CheckboxField,
  Field,
  Input,
  PrefixedInput,
  SettingsCard,
  Switch,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { type FormEvent, useId, useMemo, useState } from "react";
import { ApiError } from "../../../lib/auth-client";
import { PageDesignCard } from "../../designs/design-card";
import {
  finalSlug,
  GroupField,
  ImageField,
  typedSlug,
} from "../../store/admin/shared";
import { adminCourses, adminCoursesOptions } from "../queries";
import { failed, keep, SaveBar } from "./course-shared";
import { courseDesignKind } from "./design-kind";

// --- Details -------------------------------------------------------------------

type DetailsDraft = {
  title: string;
  slug: string;
  summary: string;
  about: string;
  cover: string;
  coverAlt: string;
  teachers: string[];
  outcomes: string;
  faq: CourseFaq[];
  followUp: boolean;
  followHeading: string;
  followText: string;
  followLabel: string;
  followHref: string;
  certificates: boolean;
  comments: boolean;
  seoTitle: string;
  seoDescription: string;
};

const draftOf = (course: AdminCourse): DetailsDraft => ({
  title: course.title,
  slug: course.slug,
  summary: course.summary,
  about: course.about,
  cover: course.cover?.src ?? "",
  coverAlt: course.cover?.alt ?? "",
  teachers: course.teachers,
  outcomes: course.outcomes.join("\n"),
  faq: course.faq,
  followUp: !!course.followUp,
  followHeading: course.followUp?.heading ?? "",
  followText: course.followUp?.text ?? "",
  followLabel: course.followUp?.label ?? "",
  followHref: course.followUp?.href ?? "",
  certificates: course.certificates,
  comments: course.comments ?? true,
  seoTitle: course.seoTitle,
  seoDescription: course.seoDescription,
});

const inputOf = (draft: DetailsDraft): CourseInput => ({
  title: draft.title,
  slug: finalSlug(draft.slug),
  summary: draft.summary,
  about: draft.about,
  cover: draft.cover.trim()
    ? { src: draft.cover.trim(), alt: draft.coverAlt }
    : null,
  teachers: draft.teachers,
  outcomes: draft.outcomes
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean),
  faq: draft.faq.filter((item) => item.question.trim() || item.answer.trim()),
  followUp: draft.followUp
    ? {
        heading: draft.followHeading,
        text: draft.followText,
        label: draft.followLabel,
        href: draft.followHref,
      }
    : null,
  certificates: draft.certificates,
  comments: draft.comments,
  seoTitle: draft.seoTitle,
  seoDescription: draft.seoDescription,
});

export function Details({
  course,
  readOnly,
}: {
  course: AdminCourse;
  readOnly: boolean;
}) {
  const list = useQuery(adminCoursesOptions);
  const authors = list.data?.authors ?? [];
  const ids = {
    title: useId(),
    slug: useId(),
    summary: useId(),
    about: useId(),
    alt: useId(),
    outcomes: useId(),
    follow: useId(),
    heading: useId(),
    text: useId(),
    label: useId(),
    href: useId(),
    certificates: useId(),
    comments: useId(),
    seoTitle: useId(),
    seoDescription: useId(),
  };
  const saved = useMemo(() => draftOf(course), [course]);
  const [draft, setDraft] = useState(saved);
  const [problems, setProblems] = useState<Map<string, string>>(new Map());
  const [serverError, setServerError] = useState<string | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const set = <K extends keyof DetailsDraft>(key: K, value: DetailsDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const issue = (...path: (string | number)[]) =>
    problems.get(path.join(".")) ?? null;
  const save = useMutation({
    mutationFn: (input: CourseInput) =>
      adminCourses.update(course.id, {
        ...input,
        baseUpdatedAt: course.updatedAt,
      }),
    onSuccess: (next) => {
      keep(next);
      toast.success("Saved");
    },
    onError: (error) => {
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        /address|slug/i.test(error.message)
      )
        setProblems(new Map([["slug", error.message]]));
      else setServerError(failed(error));
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setServerError(null);
    const input = inputOf(draft);
    const parsed = courseInputSchema.safeParse(input);
    if (!parsed.success) {
      setProblems(
        new Map(
          parsed.error.issues.map((one) => [one.path.join("."), one.message]),
        ),
      );
      return;
    }
    setProblems(new Map());
    save.mutate(input);
  };
  return (
    <form noValidate className="grid gap-7.5" onSubmit={submit}>
      <fieldset disabled={readOnly} className="contents">
        <legend className="sr-only">Details</legend>
        {serverError && (
          <Alert tone="danger" title="Not saved">
            {serverError}
          </Alert>
        )}
        <SettingsCard title="Course">
          <Field label="Title" htmlFor={ids.title} error={issue("title")}>
            <Input
              id={ids.title}
              value={draft.title}
              maxLength={courseLimits.title}
              onChange={(event) => set("title", event.target.value)}
            />
          </Field>
          <Field
            label="Address"
            htmlFor={ids.slug}
            hint={
              course.status === "published"
                ? "Changing it moves every lesson too; the old addresses redirect."
                : undefined
            }
            error={issue("slug")}
          >
            <PrefixedInput
              id={ids.slug}
              prefix="/courses/"
              value={draft.slug}
              maxLength={courseLimits.slug}
              spellCheck={false}
              onChange={(event) => set("slug", typedSlug(event.target.value))}
              onBlur={() => set("slug", finalSlug(draft.slug))}
            />
          </Field>
          <Field
            label="Summary"
            htmlFor={ids.summary}
            optional
            hint="A sentence or two under the title, and on its card at /courses."
            error={issue("summary")}
          >
            <Textarea
              id={ids.summary}
              rows={2}
              value={draft.summary}
              maxLength={courseLimits.summary}
              onChange={(event) => set("summary", event.target.value)}
            />
          </Field>
          <Field
            label="About"
            htmlFor={ids.about}
            optional
            hint="Who it's for and what it covers, above the outcomes."
            error={issue("about")}
          >
            <Textarea
              id={ids.about}
              rows={4}
              value={draft.about}
              maxLength={courseLimits.about}
              onChange={(event) => set("about", event.target.value)}
            />
          </Field>
          <ImageField
            label="Cover"
            hint="4 × 3 works best. Shown in the course's hero and on its card."
            value={draft.cover}
            disabled={readOnly}
            onChange={(value) => set("cover", value)}
          />
          {draft.cover.trim() && (
            <Field
              label="Cover description"
              htmlFor={ids.alt}
              optional
              error={issue("cover", "alt")}
            >
              <Input
                id={ids.alt}
                value={draft.coverAlt}
                maxLength={300}
                placeholder="What the image shows, for screen readers"
                onChange={(event) => set("coverAlt", event.target.value)}
              />
            </Field>
          )}
        </SettingsCard>

        {/* Its page's design (PRD 156, part C2): saved on its own, not
            with the details. */}
        <PageDesignCard
          kind={courseDesignKind}
          item={course}
          extra={undefined}
          note={
            course.inPageTest
              ? "A split test of this course's page is running or paused, so another design, or another default, takes the course out of it."
              : undefined
          }
        />

        <SettingsCard
          title="Teacher"
          description="Authors from the answers library, with their photo and bio. Add one in Admin → Answers."
        >
          {authors.length === 0 ? (
            <p className="text-muted-foreground">No authors yet.</p>
          ) : (
            <GroupField label="Taught by">
              {authors.map((author) => (
                <CheckboxField
                  key={author.id}
                  label={author.name}
                  description={`/authors/${author.slug}`}
                  checked={draft.teachers.includes(author.id)}
                  disabled={
                    readOnly ||
                    (!draft.teachers.includes(author.id) &&
                      draft.teachers.length >= courseLimits.teachers)
                  }
                  onCheckedChange={(on) =>
                    set(
                      "teachers",
                      on
                        ? [...draft.teachers, author.id]
                        : draft.teachers.filter((id) => id !== author.id),
                    )
                  }
                />
              ))}
            </GroupField>
          )}
        </SettingsCard>

        <SettingsCard title="What students will be able to do">
          <Field
            label="Outcomes"
            htmlFor={ids.outcomes}
            optional
            hint={`One per line, up to ${courseLimits.outcomes}. Start each with a verb: "Price an offer people switch for".`}
            error={issue("outcomes")}
          >
            <Textarea
              id={ids.outcomes}
              rows={5}
              value={draft.outcomes}
              onChange={(event) => set("outcomes", event.target.value)}
            />
          </Field>
        </SettingsCard>

        <SettingsCard
          title="Questions"
          description="Shown on the course page, and to search as FAQ."
        >
          {draft.faq.map((item, index) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: rows have no id, and are only added or removed at a place
              key={index}
              className="grid gap-2 rounded-lg border border-(--fr-card-border) p-3"
            >
              <span className="flex items-center gap-2">
                <Input
                  aria-label={`Question ${index + 1}`}
                  placeholder="Question"
                  value={item.question}
                  maxLength={courseLimits.question}
                  aria-invalid={!!issue("faq", index, "question") || undefined}
                  onChange={(event) =>
                    set(
                      "faq",
                      draft.faq.map((one, at) =>
                        at === index
                          ? { ...one, question: event.target.value }
                          : one,
                      ),
                    )
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove question ${index + 1}`}
                  onClick={() =>
                    set(
                      "faq",
                      draft.faq.filter((_, at) => at !== index),
                    )
                  }
                >
                  <X />
                </Button>
              </span>
              <Textarea
                aria-label={`Answer ${index + 1}`}
                placeholder="Answer"
                rows={3}
                value={item.answer}
                maxLength={courseLimits.answer}
                aria-invalid={!!issue("faq", index, "answer") || undefined}
                onChange={(event) =>
                  set(
                    "faq",
                    draft.faq.map((one, at) =>
                      at === index
                        ? { ...one, answer: event.target.value }
                        : one,
                    ),
                  )
                }
              />
              {(issue("faq", index, "question") ||
                issue("faq", index, "answer")) && (
                <p className="text-(--fr-danger) text-[11px]">
                  {issue("faq", index, "question") ??
                    issue("faq", index, "answer")}
                </p>
              )}
            </div>
          ))}
          {draft.faq.length < courseLimits.faq && (
            <div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  set("faq", [...draft.faq, { question: "", answer: "" }])
                }
              >
                <Plus />
                Add a question
              </Button>
            </div>
          )}
        </SettingsCard>

        <SettingsCard
          title="After the last lesson"
          description="What a student gets when they finish: a certificate if you give them, and one honest next step (another course, a product or any page)."
        >
          <div className="grid gap-1">
            <span className="flex items-center gap-2.5">
              <Switch
                id={ids.certificates}
                checked={draft.certificates}
                disabled={readOnly}
                onCheckedChange={(on) => set("certificates", on)}
              />
              <label htmlFor={ids.certificates} className="text-foreground">
                Give a certificate of completion
              </label>
            </span>
            <p className="pl-9.5 text-[12px] text-muted-foreground">
              Students who finish every lesson get a certificate with their
              name, a PDF and a public link anyone can check. Turning this off
              stops new ones; certificates already given keep working.
            </p>
          </div>
          <span className="flex items-center gap-2.5">
            <Switch
              id={ids.follow}
              checked={draft.followUp}
              disabled={readOnly}
              onCheckedChange={(on) => set("followUp", on)}
            />
            <label htmlFor={ids.follow} className="text-foreground">
              Offer a next step
            </label>
          </span>
          {draft.followUp && (
            <>
              <Field
                label="Heading"
                htmlFor={ids.heading}
                error={issue("followUp", "heading")}
              >
                <Input
                  id={ids.heading}
                  value={draft.followHeading}
                  maxLength={courseLimits.followLabel}
                  onChange={(event) => set("followHeading", event.target.value)}
                />
              </Field>
              <Field
                label="Text"
                htmlFor={ids.text}
                optional
                error={issue("followUp", "text")}
              >
                <Textarea
                  id={ids.text}
                  rows={2}
                  value={draft.followText}
                  maxLength={courseLimits.followText}
                  onChange={(event) => set("followText", event.target.value)}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Button"
                  htmlFor={ids.label}
                  error={issue("followUp", "label")}
                >
                  <Input
                    id={ids.label}
                    value={draft.followLabel}
                    maxLength={courseLimits.followLabel}
                    onChange={(event) => set("followLabel", event.target.value)}
                  />
                </Field>
                <Field
                  label="Goes to"
                  htmlFor={ids.href}
                  error={issue("followUp", "href")}
                >
                  <Input
                    id={ids.href}
                    value={draft.followHref}
                    placeholder="/products/…"
                    spellCheck={false}
                    onChange={(event) => set("followHref", event.target.value)}
                  />
                </Field>
              </div>
            </>
          )}
        </SettingsCard>

        <SettingsCard
          title="Comments"
          description="Members discuss each lesson under it. Admin → Comments holds the moderation and the site's switch."
        >
          <div className="grid gap-1">
            <span className="flex items-center gap-2.5">
              <Switch
                id={ids.comments}
                checked={draft.comments}
                disabled={readOnly}
                onCheckedChange={(on) => set("comments", on)}
              />
              <label htmlFor={ids.comments} className="text-foreground">
                Comments on its lessons
              </label>
            </span>
            <p className="pl-9.5 text-[12px] text-muted-foreground">
              Students who can open a lesson comment under it and reply one
              level deep; its teachers' comments are marked. Turning this off
              hides them; nothing is deleted.
            </p>
          </div>
        </SettingsCard>

        <SettingsCard
          title="Search"
          description="Blank uses the title and summary."
        >
          <Field
            label="Title in search"
            htmlFor={ids.seoTitle}
            optional
            error={issue("seoTitle")}
          >
            <Input
              id={ids.seoTitle}
              value={draft.seoTitle}
              maxLength={courseLimits.seoTitle}
              onChange={(event) => set("seoTitle", event.target.value)}
            />
          </Field>
          <Field
            label="Description in search"
            htmlFor={ids.seoDescription}
            optional
            error={issue("seoDescription")}
          >
            <Textarea
              id={ids.seoDescription}
              rows={2}
              value={draft.seoDescription}
              maxLength={courseLimits.seoDescription}
              onChange={(event) => set("seoDescription", event.target.value)}
            />
          </Field>
        </SettingsCard>
      </fieldset>
      {!readOnly && (
        <SaveBar
          dirty={dirty}
          busy={save.isPending}
          onDiscard={() => {
            setDraft(saved);
            setProblems(new Map());
            setServerError(null);
          }}
        />
      )}
    </form>
  );
}
