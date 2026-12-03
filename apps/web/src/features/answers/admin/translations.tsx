/*
 * An answer's translations in its editor (PRD 60): one row per language the
 * site offers, to start a translation, open it, see it live or remove it.
 * A translation whose original changed since is flagged; the translation
 * editor says which fields.
 */
import {
  type AdminAnswer,
  type AnswerTranslationSummary,
  answerTextLabels,
  answerTranslationSchema,
  siteLanguage,
} from "@repo/contracts";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Feedback,
  PanelSection,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Ellipsis, Languages } from "lucide-react";
import { post, remove } from "../../../lib/api";
import { TranslationStatus } from "../../admin/page-translations";
import { DraftedByAgent } from "../../agent-tools/agent-handoff";
import {
  answersAdminKey,
  answerTranslationPath,
  answerTranslationsOptions,
  answerTranslationsPath,
} from "./queries";

/** "Original changed": the original's fields edited since it was translated. */
export function OutdatedBadge({
  translation,
  labels = answerTextLabels,
}: {
  translation:
    | Pick<AnswerTranslationSummary, "outdated">
    | {
        outdated: readonly string[];
      };
  /** The fields' names: an answer's by default. */
  labels?: Readonly<Record<string, string>>;
}) {
  if (translation.outdated.length === 0) return null;
  const fields = translation.outdated
    .map((key) => labels[key]?.split(" (")[0]?.toLowerCase())
    .join(", ");
  return (
    <Badge
      variant="label"
      className="text-amber-700"
      title={`The original's ${fields} changed since this was translated`}
    >
      Original changed
    </Badge>
  );
}

export function AnswerLanguages({ answer }: { answer: AdminAnswer }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const list = useQuery(answerTranslationsOptions(answer.id));
  const done = () =>
    void queryClient.invalidateQueries({
      queryKey: [...answersAdminKey, "translations", answer.id],
    });
  const start = useMutation({
    mutationFn: (language: string) =>
      post(answerTranslationsPath(answer.id), answerTranslationSchema, {
        language,
      }),
    onSuccess: (translation) => {
      done();
      void navigate({
        to: "/admin/answers/$answerId/translations/$language",
        params: { answerId: answer.id, language: translation.language },
      });
    },
  });
  const drop = useMutation({
    mutationFn: (language: string) =>
      remove(answerTranslationPath(answer.id, language)),
    onSuccess: done,
  });
  const offered = list.data?.languages ?? [];
  // A site in one language has nothing to translate into.
  if (!list.data || offered.length === 0) return null;
  return (
    <PanelSection title="Languages">
      <div className="grid gap-2 pb-2" data-testid="answer-languages">
        {answer.status !== "published" && (
          <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
            Translations go live only once this answer is published.
          </p>
        )}
        <ul aria-label="Translations" className="m-0 grid list-none p-0">
          {offered.map((code) => {
            const language = siteLanguage(code);
            const translation = list.data.translations.find(
              (item) => item.language === code,
            );
            const busy =
              (start.isPending && start.variables === code) ||
              (drop.isPending && drop.variables === code);
            return (
              <li
                key={code}
                aria-label={language?.name ?? code}
                className="grid min-h-10 grid-cols-[90px_1fr_auto] items-center gap-2.5 pl-2.5"
              >
                <span className="truncate text-label" title={language?.name}>
                  {language?.native ?? code}
                </span>
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <TranslationStatus translation={translation} />
                  {translation && <OutdatedBadge translation={translation} />}
                  {translation?.draftedByAgent && <DraftedByAgent short />}
                </span>
                <span className="flex items-center gap-1">
                  {!translation ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={busy}
                      onClick={() => start.mutate(code)}
                    >
                      <Languages />
                      Translate
                    </Button>
                  ) : (
                    <>
                      <Button asChild size="sm" variant="secondary">
                        <Link
                          to="/admin/answers/$answerId/translations/$language"
                          params={{ answerId: answer.id, language: code }}
                        >
                          Edit
                        </Link>
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`More for ${language?.name ?? code}`}
                            disabled={busy}
                          >
                            <Ellipsis />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {translation.status === "published" &&
                            answer.status === "published" && (
                              <DropdownMenuItem asChild>
                                <a
                                  href={translation.path}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  View live
                                </a>
                              </DropdownMenuItem>
                            )}
                          <DropdownMenuItem
                            className="text-destructive"
                            onSelect={() => drop.mutate(code)}
                          >
                            Delete translation
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        <Feedback error={start.error?.message ?? drop.error?.message} />
      </div>
    </PanelSection>
  );
}
