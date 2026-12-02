/*
 * A course's translations (PRD 99, part C2), through PRD 54's languages:
 * the course page's words (title, summary, about, outcomes, questions,
 * module and lesson titles) beside the original, saved as a draft and
 * published per language at /<language>/courses/<slug>. Lesson bodies are
 * pages, translated in the page editor. Below, the player's and course
 * pages' fixed words in the language, shared by every course.
 */
import {
  type AdminCourse,
  type CourseTranslation,
  type CourseTranslationSummary,
  type SiteLanguageCode,
  siteLanguage,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  ConfirmAction,
  Field,
  Input,
  SettingsCard,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { queryClient } from "../../../lib/query-client";
import { TranslationStatus } from "../../admin/page-translations";
import { AgentPrompt, DraftedByAgent } from "../../agent-tools/agent-handoff";
import {
  courseTranslationOptions,
  courseTranslations,
  courseTranslationsOptions,
  courseWordsOptions,
} from "../queries";

const languageName = (code: string) => siteLanguage(code)?.name ?? code;

/** Text worth a textarea: long fields, and anything already on several lines. */
const isLong = (max: number, original: string) =>
  max > 300 || original.includes("\n");

function refresh(courseId: string) {
  return queryClient.invalidateQueries({
    queryKey: courseTranslationsOptions(courseId).queryKey,
  });
}

function Editor({
  course,
  translation,
  readOnly,
}: {
  course: AdminCourse;
  translation: CourseTranslation;
  readOnly: boolean;
}) {
  const { language } = translation;
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(translation.fields.map((f) => [f.key, f.text])),
  );
  const changed = translation.fields.filter(
    (field) => (draft[field.key] ?? "") !== field.text,
  );
  const outdated = new Set(translation.outdated);
  const adopt = (next: CourseTranslation) => {
    queryClient.setQueryData(
      courseTranslationOptions(course.id, language).queryKey,
      next,
    );
    void refresh(course.id);
  };
  const save = useMutation({
    mutationFn: () =>
      courseTranslations.save(course.id, language, {
        fields: Object.fromEntries(
          changed.map((field) => [field.key, draft[field.key] ?? ""]),
        ),
        baseUpdatedAt: translation.baseUpdatedAt,
      }),
    onSuccess: (next) => {
      adopt(next);
      toast.success("Saved the draft");
    },
    onError: (error) => toast.error(error.message),
  });
  const publish = useMutation({
    mutationFn: (action: "publish" | "unpublish") =>
      action === "publish"
        ? courseTranslations.publish(
            course.id,
            language,
            translation.baseUpdatedAt,
          )
        : courseTranslations.unpublish(course.id, language),
    onSuccess: (next, action) => {
      adopt(next);
      toast.success(action === "publish" ? "Published" : "Unpublished");
    },
    onError: (error) => toast.error(error.message),
  });
  const navigate = useNavigate({ from: "/admin/courses/$courseId" });
  const removing = useMutation({
    mutationFn: () => courseTranslations.remove(course.id, language),
    onSuccess: () => {
      queryClient.removeQueries({
        queryKey: courseTranslationOptions(course.id, language).queryKey,
      });
      void refresh(course.id);
      void navigate({
        search: (prev) => ({ ...prev, language: undefined }),
        replace: true,
      });
      toast.success("Deleted the translation");
    },
    onError: (error) => toast.error(error.message),
  });
  const published = translation.status === "published";
  return (
    <SettingsCard
      title={languageName(language)}
      description={
        published
          ? `Visitors see it at ${translation.path}.`
          : `A draft: ${translation.path} opens once it's published.`
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <TranslationStatus translation={translation} />
        <span className="text-muted-foreground tabular-nums">
          {translation.translated} of {translation.total} translated
        </span>
        {translation.draftedByAgent && <DraftedByAgent />}
        <span className="flex-1" />
        {published && (
          <Button asChild variant="ghost" size="sm">
            <a href={translation.path} target="_blank" rel="noreferrer">
              <ExternalLink />
              View
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </Button>
        )}
      </div>
      {translation.outdated.length > 0 && (
        <Alert tone="warning">
          The original changed since{" "}
          {translation.outdated.length === 1
            ? "one field was"
            : `${translation.outdated.length} fields were`}{" "}
          translated: they're marked below.
        </Alert>
      )}
      <div className="grid gap-4">
        {translation.fields.map((field) => {
          const id = `translation-${field.key}`;
          const value = draft[field.key] ?? "";
          const set = (text: string) =>
            setDraft((prev) => ({ ...prev, [field.key]: text }));
          return (
            <Field
              key={field.key}
              label={
                <span className="flex items-center gap-1.5">
                  {field.label}
                  {outdated.has(field.key) && (
                    <Badge variant="warning">Original changed</Badge>
                  )}
                </span>
              }
              htmlFor={id}
              hint={
                <span className="line-clamp-3 whitespace-pre-line">
                  {field.original}
                </span>
              }
            >
              {isLong(field.max, field.original) ? (
                <Textarea
                  id={id}
                  rows={4}
                  value={value}
                  maxLength={field.max}
                  readOnly={readOnly}
                  placeholder={field.original.slice(0, 120)}
                  onChange={(event) => set(event.currentTarget.value)}
                />
              ) : (
                <Input
                  id={id}
                  value={value}
                  maxLength={field.max}
                  readOnly={readOnly}
                  placeholder={field.original}
                  onChange={(event) => set(event.currentTarget.value)}
                />
              )}
            </Field>
          );
        })}
      </div>
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={!changed.length}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            Save draft
          </Button>
          <Button
            disabled={
              changed.length > 0 ||
              translation.translated === 0 ||
              (published && !translation.hasUnpublishedChanges)
            }
            loading={publish.isPending && publish.variables === "publish"}
            onClick={() => publish.mutate("publish")}
            title={changed.length ? "Save the draft first" : undefined}
          >
            {published ? "Publish changes" : "Publish"}
          </Button>
          {published && (
            <Button
              variant="ghost"
              loading={publish.isPending && publish.variables === "unpublish"}
              onClick={() => publish.mutate("unpublish")}
            >
              Unpublish
            </Button>
          )}
          <span className="flex-1" />
          <ConfirmAction
            title={`Delete the ${languageName(language)} translation?`}
            description="Its words go, and its address stops working. The course itself doesn't change."
            confirmLabel="Delete"
            onConfirm={() => removing.mutate()}
          >
            Delete
          </ConfirmAction>
        </div>
      )}
    </SettingsCard>
  );
}

function LanguageEditor({
  course,
  language,
  readOnly,
}: {
  course: AdminCourse;
  language: string;
  readOnly: boolean;
}) {
  const query = useQuery(courseTranslationOptions(course.id, language));
  if (query.isError)
    return <QueryError error={query.error} retry={() => query.refetch()} />;
  if (!query.data) return <Loading />;
  return (
    <Editor
      key={`${language}-${query.data.baseUpdatedAt}`}
      course={course}
      translation={query.data}
      readOnly={readOnly}
    />
  );
}

/** The fixed words of the course pages and player, in one language. */
function Words({
  language,
  readOnly,
}: {
  language: string;
  readOnly: boolean;
}) {
  const query = useQuery(courseWordsOptions(language));
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const save = useMutation({
    mutationFn: (words: Record<string, string>) =>
      courseTranslations.saveWords(language, words),
    onSuccess: (next) => {
      queryClient.setQueryData(courseWordsOptions(language).queryKey, next);
      setDraft(null);
      toast.success("Saved the words");
    },
    onError: (error) => toast.error(error.message),
  });
  const data = query.data;
  const words = draft ?? data?.words ?? {};
  return (
    <SettingsCard
      title={`Buttons and labels in ${languageName(language)}`}
      description="The words every course page and the player use: Mark complete, Next lesson, 3 of 9 lessons. Shared by all your courses; left empty, a word stays in English. Keep the {braces}: they're filled in."
    >
      {query.isError ? (
        <QueryError error={query.error} retry={() => query.refetch()} />
      ) : !data ? (
        <Loading />
      ) : (
        <details className="group">
          <summary className="cursor-pointer text-tint">
            Edit the {Object.keys(data.defaults).length} words
          </summary>
          <div className="grid gap-3 pt-3 sm:grid-cols-2">
            {Object.entries(data.defaults).map(([key, english]) => (
              <Field
                key={key}
                label={data.labels[key] ?? key}
                htmlFor={`course-word-${key}`}
              >
                <Input
                  id={`course-word-${key}`}
                  value={words[key] ?? ""}
                  placeholder={english}
                  maxLength={200}
                  readOnly={readOnly}
                  onChange={(event) => {
                    const text = event.currentTarget.value;
                    setDraft({ ...words, [key]: text });
                  }}
                />
              </Field>
            ))}
          </div>
          {!readOnly && (
            <div className="pt-3">
              <Button
                variant="secondary"
                disabled={!draft}
                loading={save.isPending}
                onClick={() => draft && save.mutate(draft)}
              >
                Save the words
              </Button>
            </div>
          )}
        </details>
      )}
    </SettingsCard>
  );
}

export function TranslationsTab({
  course,
  language,
  readOnly,
}: {
  course: AdminCourse;
  language?: SiteLanguageCode;
  readOnly: boolean;
}) {
  const query = useQuery(courseTranslationsOptions(course.id));
  if (query.isError)
    return <QueryError error={query.error} retry={() => query.refetch()} />;
  const data = query.data;
  if (!data) return <Loading />;
  if (!data.languages.length)
    return (
      <Alert tone="info" title="Your site speaks one language">
        Add another in{" "}
        <Link to="/admin/site/languages" className="text-tint underline">
          Site settings → Languages
        </Link>
        , then translate the course page and player here.
      </Alert>
    );
  const byLanguage = new Map<string, CourseTranslationSummary>(
    data.translations.map((row) => [row.language, row]),
  );
  const current =
    language && data.languages.includes(language) ? language : undefined;
  return (
    <div className="grid gap-6">
      <SettingsCard
        title="Languages"
        description="The course page and the player in your site's other languages. Lesson pages are translated in the page editor, like any page."
      >
        <ul className="grid divide-y divide-border">
          {data.languages.map((code) => {
            const row = byLanguage.get(code);
            return (
              <li
                key={code}
                className="flex flex-wrap items-center gap-2 py-2 first:pt-0 last:pb-0"
              >
                <span className="min-w-28 font-[550] text-foreground">
                  {languageName(code)}
                </span>
                <TranslationStatus translation={row} />
                {row && (
                  <span className="text-muted-foreground tabular-nums">
                    {row.translated} of {row.total}
                  </span>
                )}
                {row && row.outdated.length > 0 && (
                  <Badge variant="warning">Original changed</Badge>
                )}
                <span className="flex-1" />
                <Button asChild variant="ghost" size="sm">
                  <Link
                    to="/admin/courses/$courseId"
                    params={{ courseId: course.id }}
                    search={(prev) => ({
                      ...prev,
                      tab: "translations",
                      language: code,
                    })}
                    replace
                    aria-current={current === code ? "true" : undefined}
                  >
                    {row ? "Edit" : readOnly ? "Open" : "Translate"}
                  </Link>
                </Button>
              </li>
            );
          })}
        </ul>
        <AgentPrompt
          prompt={`Translate the course ${course.title} (${course.id}) into ${data.languages.map(languageName).join(", ")}: read it with get_course_text and save each language with save_course_translation. Then translate its lesson pages with get_page_text and save_page_translation.`}
        />
      </SettingsCard>
      {current && (
        <>
          <LanguageEditor
            key={current}
            course={course}
            language={current}
            readOnly={readOnly}
          />
          <Words
            key={`words-${current}`}
            language={current}
            readOnly={readOnly}
          />
        </>
      )}
    </div>
  );
}
