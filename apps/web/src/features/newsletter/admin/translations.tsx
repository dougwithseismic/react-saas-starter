/*
 * A post's translations (PRD 100, part C2), through PRD 54's languages:
 * its title, subtitle, body, the part below the paywall break and its
 * search words beside the original, saved as a draft and published per
 * language at /<language>/newsletter/<slug>. The web only: emails go out
 * in the default language.
 */
import {
  type AdminPost,
  type PostTranslation,
  type PostTranslationSummary,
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
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { queryClient } from "../../../lib/query-client";
import { TranslationStatus } from "../../admin/page-translations";
import { AgentPrompt, DraftedByAgent } from "../../agent-tools/agent-handoff";
import {
  postTranslationOptions,
  postTranslations,
  postTranslationsOptions,
} from "../queries";

const languageName = (code: string) => siteLanguage(code)?.name ?? code;

/** The body and paid part get room; short fields stay on one line. */
const rowsFor = (key: string, original: string) =>
  key === "body" || key === "paidBody"
    ? 10
    : original.length > 120 || original.includes("\n")
      ? 3
      : 0;

function refresh(postId: string) {
  return queryClient.invalidateQueries({
    queryKey: postTranslationsOptions(postId).queryKey,
  });
}

function Editor({
  post,
  translation,
  readOnly,
  onClose,
}: {
  post: AdminPost;
  translation: PostTranslation;
  readOnly: boolean;
  onClose: () => void;
}) {
  const { language } = translation;
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(translation.fields.map((f) => [f.key, f.text])),
  );
  const changed = translation.fields.filter(
    (field) => (draft[field.key] ?? "") !== field.text,
  );
  const outdated = new Set<string>(translation.outdated);
  const adopt = (next: PostTranslation) => {
    queryClient.setQueryData(
      postTranslationOptions(post.id, language).queryKey,
      next,
    );
    void refresh(post.id);
  };
  const save = useMutation({
    mutationFn: () =>
      postTranslations.save(post.id, language, {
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
        ? postTranslations.publish(post.id, language, translation.baseUpdatedAt)
        : postTranslations.unpublish(post.id, language),
    onSuccess: (next, action) => {
      adopt(next);
      toast.success(action === "publish" ? "Published" : "Unpublished");
    },
    onError: (error) => toast.error(error.message),
  });
  const removing = useMutation({
    mutationFn: () => postTranslations.remove(post.id, language),
    onSuccess: () => {
      queryClient.removeQueries({
        queryKey: postTranslationOptions(post.id, language).queryKey,
      });
      void refresh(post.id);
      onClose();
      toast.success("Deleted the translation");
    },
    onError: (error) => toast.error(error.message),
  });
  const published = translation.status === "published";
  const live = published && post.status === "published";
  const hasTitle = !!(draft.title ?? "").trim();
  return (
    <section
      aria-label={`${languageName(language)} translation`}
      className="grid gap-4 rounded-lg border border-border p-4"
    >
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-[550] text-foreground">
            {languageName(language)}
          </h2>
          <TranslationStatus translation={translation} />
          {translation.draftedByAgent && <DraftedByAgent short />}
          <span className="flex-1" />
          {live && (
            <Button asChild variant="ghost" size="sm">
              <a href={translation.path} target="_blank" rel="noreferrer">
                <ExternalLink />
                View
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </Button>
          )}
        </div>
        <p className="text-muted-foreground leading-[1.5]">
          <span className="tabular-nums">
            {translation.translated} of {translation.total}
          </span>{" "}
          translated.{" "}
          {live
            ? `Readers see it at ${translation.path}.`
            : published
              ? `It shows at ${translation.path} once the post is published.`
              : `A draft: ${translation.path} opens once it's published.`}
        </p>
      </div>
      {translation.outdated.length > 0 && (
        <Alert tone="warning">
          The post changed since{" "}
          {translation.outdated.length === 1
            ? "one field was"
            : `${translation.outdated.length} fields were`}{" "}
          translated: they're marked below.
        </Alert>
      )}
      <div className="grid gap-4">
        {translation.fields.map((field) => {
          const id = `post-translation-${field.key}`;
          const value = draft[field.key] ?? "";
          const set = (text: string) =>
            setDraft((prev) => ({ ...prev, [field.key]: text }));
          const rows = rowsFor(field.key, field.original);
          return (
            <Field
              key={field.key}
              label={
                <span className="flex flex-wrap items-center gap-1.5">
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
              {rows ? (
                <Textarea
                  id={id}
                  rows={rows}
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
      {translation.fields.some((field) => field.key === "paidBody") && (
        <p className="text-muted-foreground leading-[1.5]">
          The part below the paywall break stays behind the post's lock in every
          language.
        </p>
      )}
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
              !hasTitle ||
              (published && !translation.hasUnpublishedChanges)
            }
            loading={publish.isPending && publish.variables === "publish"}
            onClick={() => publish.mutate("publish")}
            title={
              changed.length
                ? "Save the draft first"
                : !hasTitle
                  ? "Translate the title first"
                  : undefined
            }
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
            description="Its words go, and its address stops working. The post itself doesn't change."
            confirmLabel="Delete"
            onConfirm={() => removing.mutate()}
          >
            Delete
          </ConfirmAction>
        </div>
      )}
    </section>
  );
}

function LanguageEditor({
  post,
  language,
  readOnly,
  onClose,
}: {
  post: AdminPost;
  language: string;
  readOnly: boolean;
  onClose: () => void;
}) {
  const query = useQuery(postTranslationOptions(post.id, language));
  if (query.isError)
    return <QueryError error={query.error} retry={() => query.refetch()} />;
  if (!query.data) return <Loading />;
  return (
    <Editor
      key={`${language}-${query.data.baseUpdatedAt}`}
      post={post}
      translation={query.data}
      readOnly={readOnly}
      onClose={onClose}
    />
  );
}

/** The editor's Translations panel: its languages, and the one open. */
export function PostTranslations({
  post,
  language,
  readOnly,
  onLanguage,
}: {
  post: AdminPost;
  language?: SiteLanguageCode;
  readOnly: boolean;
  onLanguage: (language: SiteLanguageCode | undefined) => void;
}) {
  const query = useQuery(postTranslationsOptions(post.id));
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
        , then translate this post here.
      </Alert>
    );
  const byLanguage = new Map<string, PostTranslationSummary>(
    data.translations.map((row) => [row.language, row]),
  );
  const current =
    language && data.languages.includes(language) ? language : undefined;
  return (
    <div className="grid gap-4">
      <p className="text-muted-foreground leading-[1.5]">
        This post on the web in your site's other languages, from what you last
        saved. Emails go out in {languageName(data.defaultLanguage)}.
      </p>
      <ul className="grid divide-y divide-border">
        {data.languages.map((code) => {
          const row = byLanguage.get(code);
          return (
            <li
              key={code}
              className="flex flex-wrap items-center gap-2 py-2 first:pt-0 last:pb-0"
            >
              <span className="min-w-24 font-[550] text-foreground">
                {languageName(code)}
              </span>
              <TranslationStatus translation={row} />
              {row && row.outdated.length > 0 && (
                <Badge variant="warning">Original changed</Badge>
              )}
              <span className="flex-1" />
              <Button
                variant="ghost"
                size="sm"
                aria-pressed={current === code}
                onClick={() => onLanguage(current === code ? undefined : code)}
              >
                {current === code
                  ? "Close"
                  : row
                    ? "Edit"
                    : readOnly
                      ? "Open"
                      : "Translate"}
              </Button>
            </li>
          );
        })}
      </ul>
      <AgentPrompt
        prompt={`Translate the newsletter post “${post.title}” (${post.id}) into ${data.languages.map(languageName).join(", ")}: read it with get_post_text and save each language with save_post_translation. Keep its links as they are.`}
      />
      {current && (
        <LanguageEditor
          key={current}
          post={post}
          language={current}
          readOnly={readOnly}
          onClose={() => onLanguage(undefined)}
        />
      )}
    </div>
  );
}
