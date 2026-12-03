/*
 * A term's translations in its editor (PRD 96, part B), as an answer's
 * (PRD 60): one row per language the site offers, to start a translation,
 * open it, see it live or remove it. A translation whose original changed
 * since is flagged; the translation editor says which fields.
 */
import {
  type AdminGlossaryTerm,
  type GlossaryTranslationSummary,
  glossaryTextLabels,
  siteLanguage,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Feedback,
  PanelSection,
} from "@repo/ui";
import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Ellipsis, Languages } from "lucide-react";
import { useState } from "react";
import { TranslationStatus } from "../../admin/page-translations";
import { DraftedByAgent } from "../../agent-tools/agent-handoff";
import { glossaryKey } from "../queries";
import {
  glossaryAdminKey,
  termTranslations,
  termTranslationsKey,
  termTranslationsOptions,
} from "./queries";

/** After a translation's write: its list, the term list and public pages. */
export function refreshTranslations(queryClient: QueryClient, termId: string) {
  void queryClient.invalidateQueries({ queryKey: termTranslationsKey(termId) });
  void queryClient.invalidateQueries({
    queryKey: [...glossaryAdminKey, "list"],
  });
  void queryClient.invalidateQueries({ queryKey: glossaryKey });
}

/** "Original changed": the original's fields edited since it was translated. */
export function TermOutdatedBadge({
  translation,
}: {
  translation: Pick<GlossaryTranslationSummary, "outdated">;
}) {
  if (translation.outdated.length === 0) return null;
  const fields = translation.outdated
    .map((key) => glossaryTextLabels[key].split(" (")[0]?.toLowerCase())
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

export function TermLanguages({
  term,
  readOnly,
}: {
  term: AdminGlossaryTerm;
  readOnly: boolean;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const list = useQuery(termTranslationsOptions(term.id));
  const [deleting, setDeleting] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: (language: string) => termTranslations.start(term.id, language),
    onSuccess: (translation) => {
      refreshTranslations(queryClient, term.id);
      void navigate({
        to: "/admin/glossary/$termId/translations/$language",
        params: { termId: term.id, language: translation.language },
      });
    },
  });
  const drop = useMutation({
    mutationFn: (language: string) =>
      termTranslations.remove(term.id, language),
    onSuccess: () => refreshTranslations(queryClient, term.id),
  });
  if (list.isError)
    return (
      <PanelSection title="Languages">
        <div className="pb-2 pl-1.25">
          <Feedback error={list.error.message} />
        </div>
      </PanelSection>
    );
  if (!list.data) return null;
  const offered = list.data.languages;
  if (offered.length === 0)
    return (
      <PanelSection title="Languages">
        <p
          className="pb-2 pl-1.25 text-(--fr-text-muted) leading-[1.6]"
          data-testid="term-languages"
        >
          The site speaks one language. To translate this term, add a language
          in{" "}
          <Link to="/admin/site/languages" className="text-tint underline">
            Site settings → Languages
          </Link>
          .
        </p>
      </PanelSection>
    );
  const deletingName = deleting
    ? (siteLanguage(deleting)?.name ?? deleting)
    : "";
  return (
    <PanelSection title="Languages">
      <div className="grid gap-2 pb-2" data-testid="term-languages">
        {term.status !== "published" && (
          <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
            Translations go live only once this term is published.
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
                  {translation && (
                    <TermOutdatedBadge translation={translation} />
                  )}
                  {translation?.draftedByAgent && <DraftedByAgent short />}
                </span>
                <span className="flex items-center gap-1">
                  {!translation ? (
                    !readOnly && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={busy}
                        onClick={() => start.mutate(code)}
                      >
                        <Languages />
                        Translate
                      </Button>
                    )
                  ) : (
                    <>
                      <Button asChild size="sm" variant="secondary">
                        <Link
                          to="/admin/glossary/$termId/translations/$language"
                          params={{ termId: term.id, language: code }}
                        >
                          {readOnly ? "Open" : "Edit"}
                        </Link>
                      </Button>
                      {(!readOnly ||
                        (translation.status === "published" &&
                          term.status === "published")) && (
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
                              term.status === "published" && (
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
                            {!readOnly && (
                              <DropdownMenuItem
                                className="text-destructive"
                                onSelect={() => setDeleting(code)}
                              >
                                Delete translation
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        <Feedback error={start.error?.message ?? drop.error?.message} />
      </div>
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>
            Delete the {deletingName} translation?
          </AlertDialogTitle>
          <AlertDialogDescription>
            The translation is removed for good. Its address becomes a not found
            page, and mentions on {deletingName} pages stop linking to it.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleting) drop.mutate(deleting);
              }}
            >
              Delete translation
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </PanelSection>
  );
}
