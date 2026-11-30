/*
 * A form's designed screen (PRD 87, part A): its Thank you, Error or Closed
 * tree, drawn read-only by the site renderer with the same blocks and
 * styles as a page, inside the form's tone. Links to `#form-retry`,
 * `#form-edit` and `#form-reset` act on the form instead of navigating.
 * Screens never hold a Form block, so this never nests.
 */
import { Editor, Frame, type Resolver } from "@craftjs/core";
import {
  type FormScreenAction,
  type FormScreenKind,
  formScreenActionOf,
  formScreenActionsFor,
  type PageContent,
} from "@repo/contracts";
import { type ReactNode, type Ref, useEffect, useMemo, useRef } from "react";
import { SiteContext, useSite } from "../site/kit/editable";
import { prefersReducedMotion } from "../site/kit/motion";
import { mergeRefs } from "../site/kit/refs";
import { upgradeContent } from "../site/primitives";

export function FormScreen({
  kind,
  content,
  resolver,
  tone,
  announce,
  onAction,
  children,
  ref,
}: {
  kind: FormScreenKind;
  content: PageContent;
  resolver: Resolver;
  tone: "light" | "dark";
  /** Move focus to the screen's heading (after a send, not on load). */
  announce?: boolean;
  onAction: (action: FormScreenAction) => void;
  /** Shown under the screen, like the preview's "nothing was sent". */
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}) {
  const site = useSite();
  const root = useRef<HTMLDivElement>(null);
  const data = useMemo(
    () => JSON.stringify(upgradeContent(content)),
    [content],
  );

  // The screen announces itself: focus lands on its first heading, or on
  // the screen when it has none.
  useEffect(() => {
    if (!announce || !root.current) return;
    const target =
      root.current.querySelector<HTMLElement>("h1, h2, h3, h4, h5, h6") ??
      root.current;
    if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    // A tall form's screen can start above the fold: bring it into view.
    const box = root.current.getBoundingClientRect();
    if (box.top < 0 || box.top > window.innerHeight * 0.8)
      root.current.scrollIntoView({
        block: "start",
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
  }, [announce]);

  return (
    <div
      ref={mergeRefs(root, ref)}
      className={kind === "closed" ? "fm fm-screen" : "fm fm-screen aud-in"}
      data-tone={tone}
      data-screen={kind}
      role={
        kind === "success" ? "status" : kind === "error" ? "alert" : undefined
      }
      onClickCapture={(event) => {
        const link = (event.target as Element).closest?.("a[href]");
        const action = formScreenActionOf(link?.getAttribute("href"));
        if (!action) return;
        event.preventDefault();
        event.stopPropagation();
        // Only what this screen can do: no Try again after a send.
        if (formScreenActionsFor[kind].includes(action)) onAction(action);
      }}
    >
      <SiteContext.Provider value={{ ...site, screen: kind }}>
        <Editor key={data} resolver={resolver} enabled={false}>
          <Frame data={data} />
        </Editor>
      </SiteContext.Provider>
      {children}
    </div>
  );
}
