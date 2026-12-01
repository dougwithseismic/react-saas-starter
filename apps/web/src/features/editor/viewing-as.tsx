/*
 * Viewing as (PRD 94): who the page editor's canvas shows the page to.
 * Everyone, any account, one plan, or someone with access. Locked blocks
 * show their blocks or their paywall, and a locked page shows its first
 * sections with its paywall under them, as that visitor would meet them.
 * Nothing is saved or changed: it's a way of looking, kept for the session.
 * Shown in the canvas toolbar when the page has a lock.
 */
import { ROOT_NODE, useEditor } from "@craftjs/core";
import {
  type AccessRule,
  overlayName,
  overlaySettingsSchema,
  type Page,
  pagePath,
  passes,
  type SitePaywall,
  type ViewingAs,
  viewerFor,
  viewingAsLabels,
  viewingAsValues,
} from "@repo/contracts";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tooltip,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Eye } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { create } from "zustand";
import { pageOptions } from "../admin/queries";
import { paywallsOptions } from "../paywalls/queries";
import { EditorViewingContext } from "../site/paywall/context";
import { FallbackPaywall, PaywallView } from "../site/paywall/view";

/** Who the canvas shows the page to: kept while the editor's open. */
export const useViewingAs = create<{
  viewing: ViewingAs;
  set: (viewing: ViewingAs) => void;
}>((set) => ({ viewing: "access", set: (viewing) => set({ viewing }) }));

/** The page's own lock or its folder's, with a rule. */
function pageLock(page: Page) {
  const access = page.access ?? page.accessFolder?.access ?? null;
  return access?.rule ? { ...access, rule: access.rule } : null;
}

/** Whether the page has a lock to look through. */
function useHasLocks(page: Page) {
  const { blocks } = useEditor((state) => ({
    blocks: Object.values(state.nodes).some(
      (node) => node.data.name === "Locked",
    ),
  }));
  return blocks || !!pageLock(page);
}

/** The canvas toolbar's Viewing as menu, when the page has a lock. */
export function ViewingAsSwitch({ page }: { page: Page }) {
  const has = useHasLocks(page);
  const { viewing, set } = useViewingAs();
  if (!has) return null;
  return (
    <>
      <DropdownMenu>
        <Tooltip content="Who the canvas shows the page to" side="top">
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              aria-label={`Viewing as: ${viewingAsLabels[viewing]}`}
              data-viewing={viewing}
              className="max-w-40 gap-1.5 px-2.5"
            >
              <Eye aria-hidden="true" />
              <span className="truncate">{viewingAsLabels[viewing]}</span>
              <ChevronDown className="size-2!" />
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent side="top" align="center">
          <DropdownMenuLabel>Viewing as</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup
            value={viewing}
            onValueChange={(value) => set(value as ViewingAs)}
          >
            {viewingAsValues.map((value) => (
              <DropdownMenuRadioItem key={value} value={value}>
                {viewingAsLabels[value]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
    </>
  );
}

/** A paywall's draft as visitors would meet it, drawn in the canvas. */
function EditorPaywall({
  lock,
  title,
  path,
}: {
  lock: { rule: AccessRule; paywall: string | null };
  title: string;
  path: string;
}) {
  const list = useQuery(paywallsOptions);
  const id =
    lock.paywall ??
    list.data?.paywalls.find((paywall) => paywall.isDefault)?.id ??
    null;
  const page = useQuery({ ...pageOptions(id ?? ""), enabled: !!id });
  const { query } = useEditor();
  const fill = useEditor((state) => ({
    fill: (state.nodes[ROOT_NODE]?.data.props as { background?: string })
      ?.background,
  })).fill;
  const info = {
    rule: lock.rule,
    paywall: id ?? "",
    lock: "block" as const,
    pageTitle: title,
    path,
    preview: true,
  };
  const paywall = useMemo((): SitePaywall | null => {
    const data = page.data;
    if (!data) return null;
    const settings = overlaySettingsSchema.safeParse(
      (data.content.ROOT?.props as { overlay?: unknown } | undefined)?.overlay,
    );
    if (!settings.success) return null;
    return {
      id: data.id,
      name: overlayName(data.slug),
      title: data.title,
      settings: settings.data,
      content: data.content,
    };
  }, [page.data]);
  if (id && !page.data && !page.isError) return null;
  return (
    <div inert className="pointer-events-none">
      {paywall ? (
        <PaywallView
          paywall={paywall}
          lock={info}
          resolver={query.getOptions().resolver}
          fadeTo={fill}
        />
      ) : (
        <FallbackPaywall lock={info} />
      )}
    </div>
  );
}

/**
 * Around the page editor's canvas: hands Locked blocks who's looking and
 * how to draw their paywall, and draws a locked page as that visitor
 * would meet it.
 */
export function ViewingAsCanvas({
  page,
  children,
}: {
  page: Page;
  children: ReactNode;
}) {
  const viewing = useViewingAs((state) => state.viewing);
  const path = pagePath(page.slug);
  const value = useMemo(
    () => ({
      viewing,
      paywall: (lock: { rule: AccessRule; paywall: string | null }) => (
        <EditorPaywall lock={lock} title={page.title} path={path} />
      ),
    }),
    [viewing, page.title, path],
  );
  const lock = pageLock(page);
  const locked = !!lock && !passes(lock.rule, viewerFor(viewing));
  return (
    <EditorViewingContext.Provider value={value}>
      <div data-viewing-locked={locked || undefined}>
        {locked && (
          // The sections a visitor without access doesn't get.
          <style>{`[data-viewing-locked] > [data-block="page"] { min-height: 0 !important; }
[data-viewing-locked] > [data-block="page"] > :nth-child(n + ${lock.visible + 1}) { display: none !important; }`}</style>
        )}
        {children}
        {locked && (
          <EditorPaywall
            lock={{ rule: lock.rule, paywall: lock.paywall }}
            title={page.title}
            path={path}
          />
        )}
      </div>
    </EditorViewingContext.Provider>
  );
}
