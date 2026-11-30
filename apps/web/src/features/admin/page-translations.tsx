/*
 * A page's translations in Admin → Pages (PRD 54): one row per language the
 * site offers, to start a translation, open it in the editor, publish it or
 * take it down. The editor does the translating itself.
 */
import {
  localisedPath,
  type PageSummary,
  type PageTranslationSummary,
  pageTranslationSchema,
  siteLanguage,
  sitePartSlugs,
} from "@repo/contracts";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Feedback,
  PanelSection,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Ellipsis, Languages } from "lucide-react";
import { post, remove } from "../../lib/api";
import {
  adminKey,
  siteLanguagesOptions,
  translationPath,
  translationsOptions,
  translationsPath,
} from "./queries";

export function TranslationStatus({
  translation,
}: {
  translation?: Pick<
    PageTranslationSummary,
    "status" | "hasUnpublishedChanges"
  >;
}) {
  if (!translation)
    return <span className="text-(--fr-text-muted)">Not translated</span>;
  if (translation.status === "draft")
    return <Badge variant="neutral">Draft</Badge>;
  return (
    <span className="flex items-center gap-2">
      <Badge variant="tint">Published</Badge>
      {translation.hasUnpublishedChanges && (
        <Badge variant="label">Edited</Badge>
      )}
    </span>
  );
}

type Action = "publish" | "unpublish" | "delete";

export function PageTranslations({ page }: { page: PageSummary }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const languages = useQuery(siteLanguagesOptions);
  const translations = useQuery(translationsOptions(page.id));
  const done = () => void queryClient.invalidateQueries({ queryKey: adminKey });
  const start = useMutation({
    mutationFn: (language: string) =>
      post(translationsPath(page.id), pageTranslationSchema, { language }),
    onSuccess: (translation) => {
      done();
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId: page.id },
        search: { language: translation.language },
      });
    },
  });
  const act = useMutation({
    mutationFn: ({ language, action }: { language: string; action: Action }) =>
      action === "delete"
        ? remove(translationPath(page.id, language))
        : post(
            `${translationPath(page.id, language)}/${action}`,
            pageTranslationSchema,
          ),
    onSuccess: done,
  });
  const offered = languages.data?.languages ?? [];
  if (languages.isPending) return null;
  const addressed = !sitePartSlugs.includes(page.slug);
  return (
    <PanelSection title="Languages">
      {offered.length === 0 ? (
        <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
          Serve this page in more languages: add them in{" "}
          <Link
            to="/admin/site/languages"
            className="text-tint hover:underline"
          >
            Site settings
          </Link>
          .
        </p>
      ) : (
        <ul aria-label="Translations" className="m-0 grid list-none p-0">
          {offered.map((code) => {
            const language = siteLanguage(code);
            const translation = translations.data?.translations.find(
              (item) => item.language === code,
            );
            const busy =
              (start.isPending && start.variables === code) ||
              (act.isPending && act.variables?.language === code);
            return (
              <li
                key={code}
                aria-label={language?.name ?? code}
                className="grid min-h-10 grid-cols-[90px_1fr_auto] items-center gap-2.5 pl-2.5"
              >
                <span className="truncate text-label" title={language?.name}>
                  {language?.native ?? code}
                </span>
                <span className="min-w-0">
                  <TranslationStatus translation={translation} />
                </span>
                <span className="flex items-center gap-1">
                  {!translation ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={busy}
                      disabled={!page.id || translations.isPending}
                      onClick={() => start.mutate(code)}
                    >
                      <Languages />
                      Translate
                    </Button>
                  ) : (
                    <>
                      <Button asChild size="sm" variant="secondary">
                        <Link
                          to="/admin/pages/$pageId/edit"
                          params={{ pageId: page.id }}
                          search={{ language: code }}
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
                          {(translation.status === "draft" ||
                            translation.hasUnpublishedChanges) && (
                            <DropdownMenuItem
                              onSelect={() =>
                                act.mutate({
                                  language: code,
                                  action: "publish",
                                })
                              }
                            >
                              {translation.status === "draft"
                                ? "Publish"
                                : "Publish changes"}
                            </DropdownMenuItem>
                          )}
                          {translation.status === "published" && addressed && (
                            <DropdownMenuItem asChild>
                              <a
                                href={localisedPath(code, page.slug)}
                                target="_blank"
                                rel="noreferrer"
                              >
                                View live
                              </a>
                            </DropdownMenuItem>
                          )}
                          {translation.status === "published" && (
                            <DropdownMenuItem
                              onSelect={() =>
                                act.mutate({
                                  language: code,
                                  action: "unpublish",
                                })
                              }
                            >
                              Unpublish
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-destructive"
                            onSelect={() =>
                              act.mutate({ language: code, action: "delete" })
                            }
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
      )}
      <div className="pl-2.5">
        <Feedback error={start.error?.message ?? act.error?.message} />
      </div>
    </PanelSection>
  );
}
