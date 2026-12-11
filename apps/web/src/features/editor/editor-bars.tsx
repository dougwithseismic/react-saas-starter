import { useEditor } from "@craftjs/core";
import {
  componentInstanceBlock,
  type Page,
  pageTranslationSchema,
  type SiteLanguageCode,
  siteLanguage,
} from "@repo/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  ChevronDown,
  GitCompareArrows,
  History,
  Languages,
} from "lucide-react";
import { useState } from "react";
import { post } from "../../lib/api";
import { PageHistoryDialog } from "../admin/page-history";
import {
  adminKey,
  siteLanguagesOptions,
  translationsOptions,
  translationsPath,
} from "../admin/queries";
import { closedHistory, type PageHistorySearch } from "../admin/search";
import { comparePath } from "../design/compare/search";
import { upgradeContent } from "../site/primitives";
import { type SaveState, settingsSaved } from "./autosave";
import { sharedComponentNote } from "./content-mode";

export function EditorHistory({
  pageId,
  save,
  adopt,
  restoreBlocked,
}: {
  pageId: string;
  save: () => Promise<void>;
  adopt: (page: Page, content: Page["content"]) => void;
  /** Why restoring waits: someone else is editing (PRD 83). */
  restoreBlocked?: string;
}) {
  const navigate = useNavigate();
  const search = useSearch({ from: "/admin/pages/$pageId/edit" });
  const go = (view: PageHistorySearch, replace = true) =>
    void navigate({
      to: "/admin/pages/$pageId/edit",
      params: { pageId },
      search: (prev) => ({ ...prev, ...view }),
      replace,
      // The dialog animates itself; a page crossfade per pick lags the keys.
      viewTransition: false,
    });
  return (
    <>
      <Tooltip content="History">
        <Button
          variant="ghost"
          size="icon"
          aria-label="History"
          data-state={search.history ? "on" : undefined}
          onClick={async () => {
            await save().catch(() => undefined);
            go({ history: true }, false);
          }}
        >
          <History />
        </Button>
      </Tooltip>
      <PageHistoryDialog
        pageId={pageId}
        open={!!search.history}
        view={search}
        onView={go}
        onClose={() => go(closedHistory)}
        beforeRestore={async () => {
          await settingsSaved();
          await save();
        }}
        // The canvas gets the content as it loads a page; the cache keeps
        // the draft as saved, so history compares like with like.
        onRestored={(page) => adopt(page, upgradeContent(page.content))}
        restoreBlocked={restoreBlocked}
      />
    </>
  );
}

/**
 * Compare (PRD 110): the draft against what's live, drawn live side by
 * side, as a slider or as an overlay. Saves the canvas first. A page that
 * was never published has nothing live to compare with.
 */
export function EditorCompare({
  page,
  save,
}: {
  page: Page;
  save: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const published = page.status === "published";
  return (
    <Tooltip
      content={
        published
          ? "Compare the draft with what's live"
          : "Publish the page to compare its draft with what's live"
      }
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label="Compare"
        aria-disabled={published ? undefined : true}
        className={published ? undefined : "cursor-not-allowed opacity-50"}
        onClick={async () => {
          if (!published) return;
          await save().catch(() => undefined);
          await navigate({
            to: comparePath,
            search: { page: page.id, before: "live", after: "draft" },
          });
        }}
      >
        <GitCompareArrows />
      </Button>
    </Tooltip>
  );
}

/**
 * Which language the editor shows, in the top bar (PRD 54): the page itself
 * or one of its translations, and a way to start one that's missing.
 */
export function LanguageMenu({
  page,
  current,
  leave,
}: {
  page: Page;
  current?: SiteLanguageCode;
  leave: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const languages = useQuery(siteLanguagesOptions);
  const translations = useQuery(translationsOptions(page.id));
  const start = useMutation({
    mutationFn: async (language: SiteLanguageCode) => {
      await leave();
      return post(translationsPath(page.id), pageTranslationSchema, {
        language,
      });
    },
    onSuccess: (translation) => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId: page.id },
        search: { language: translation.language },
      });
    },
  });
  const offered = languages.data?.languages ?? [];
  if (!languages.data || (offered.length === 0 && !current)) return null;
  const label = (code: string) => siteLanguage(code)?.name ?? code;
  const go = async (language?: SiteLanguageCode) => {
    if (language === current) return;
    await leave();
    await navigate({
      to: "/admin/pages/$pageId/edit",
      params: { pageId: page.id },
      search: language ? { language } : {},
    });
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-6 gap-1.5 px-1.5 text-muted-foreground"
          aria-label={`Language: ${label(current ?? languages.data.defaultLanguage)}`}
          disabled={start.isPending}
        >
          <Languages className="size-3.5" />
          {label(current ?? languages.data.defaultLanguage)}
          <ChevronDown className="size-2!" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center">
        <DropdownMenuItem onSelect={() => void go()}>
          {label(languages.data.defaultLanguage)}
          <span className="ml-auto pl-4 text-(--fr-text-muted)">Original</span>
        </DropdownMenuItem>
        {offered.length > 0 && <DropdownMenuSeparator />}
        {offered.map((code) => {
          const translation = translations.data?.translations.find(
            (item) => item.language === code,
          );
          return translation ? (
            <DropdownMenuItem key={code} onSelect={() => void go(code)}>
              {label(code)}
              <span className="ml-auto pl-4 text-(--fr-text-muted)">
                {translation.status === "draft" ? "Draft" : "Published"}
              </span>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem key={code} onSelect={() => start.mutate(code)}>
              Translate into {label(code)}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * What a content editor's role allows, said once under the top bar; while a
 * change isn't saved, why, at every width (the save status is desktop only).
 */
export function ContentEditorBar({
  canPublish,
  state,
  error,
  reload,
}: {
  canPublish: boolean;
  state: SaveState;
  error: string | null;
  reload: () => Promise<void>;
}) {
  // A component instance is locked to them: said here, where a phone sees
  // it too (the Content panel is desktop only).
  const { shared } = useEditor((editor) => {
    const [id] = editor.events.selected;
    return {
      shared: !!id && editor.nodes[id]?.data.name === componentInstanceBlock,
    };
  });
  const [busy, setBusy] = useState(false);
  if (state === "refused" || state === "error")
    return (
      <div className="flex items-center justify-center gap-2.5 border-border border-b bg-panel px-3 py-1.5">
        <p role="alert" className="min-w-0 text-destructive leading-[1.5]">
          {error ?? "Your changes aren't saved."}
        </p>
        {/* Puts the draft as saved back on the canvas, without the change. */}
        {state === "refused" && (
          <Button
            size="sm"
            variant="secondary"
            className="shrink-0"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void reload().finally(() => setBusy(false));
            }}
          >
            Reload
          </Button>
        )}
      </div>
    );
  return (
    <p
      role="status"
      className="border-border border-b bg-panel px-3 py-1.5 text-center text-(--fr-text-muted)"
    >
      {shared ? (
        sharedComponentNote
      ) : (
        <>
          You're a content editor: change the words and pictures on this page.
          Layout, styles and code stay as they are.{" "}
          {canPublish
            ? "You can publish."
            : "Your changes save as a draft for an admin to publish."}
        </>
      )}
    </p>
  );
}
