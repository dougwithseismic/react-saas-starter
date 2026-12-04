/*
 * The admin's bar on "Preview on page" (PRD 88): the draft opens at once,
 * and this fires its triggers by hand, so each opening can be seen as
 * visitors will see it: heading to leave, the wait skipped, the page
 * scrolled to its point or its section, a form sent, or a click on its
 * link. "Would it show?" gives the verdict for this browser on this page,
 * as the live site decides it (PRD 88, part B). Loaded only for a preview.
 */
import {
  type OverlayShowTrigger,
  overlayReadsProduct,
  overlayServerNeeds,
  overlayVerdict,
  type SiteOverlay,
} from "@repo/contracts";
import { Button, Popover, PopoverContent, PopoverTrigger } from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Eye, Scale } from "lucide-react";
import { useConsent } from "../../../lib/consent";
import { overlayRulesOptions } from "../../admin/queries";
import { prefersReducedMotion } from "../kit/motion";
import { browserFacts, pageSoldOut, visitorOptions } from "./facts";
import { VerdictList } from "./verdict-list";

type Trigger = OverlayShowTrigger;

/** Scrolls the page to a point, then runs `then`. */
function scrollToTop(top: number, then: () => void) {
  if (Math.abs(window.scrollY - top) < 2 || prefersReducedMotion()) {
    window.scrollTo({ top });
    return then();
  }
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    window.removeEventListener("scrollend", finish);
    then();
  };
  window.addEventListener("scrollend", finish, { once: true });
  // Browsers without scrollend: about as long as a smooth scroll takes.
  window.setTimeout(finish, 900);
  window.scrollTo({ top, behavior: "smooth" });
}

/** Scrolls the page to a share of its height. */
function scrollTo(percent: number, then: () => void) {
  const room = document.documentElement.scrollHeight - window.innerHeight;
  scrollToTop(Math.max(0, Math.round((room * percent) / 100)), then);
}

/** The verdict for this browser on this page. */
function Verdict({
  overlay,
  path,
  language,
}: {
  overlay: SiteOverlay;
  path: string;
  language: string | null;
}) {
  const consent = useConsent();
  const rules = useQuery(overlayRulesOptions);
  const needs = overlayServerNeeds(overlay.settings).length > 0;
  const visitor = useQuery({ ...visitorOptions, enabled: needs });
  const queryClient = useQueryClient();
  const soldOut = useQuery({
    queryKey: ["site", "sold-out", path],
    queryFn: () => pageSoldOut(queryClient, path),
    enabled: overlayReadsProduct(overlay.settings),
  });
  const verdict = overlayVerdict(
    overlay.settings,
    browserFacts({
      overlay,
      path,
      language,
      visitor: visitor.data,
      consent: consent.allowed,
      soldOut: soldOut.data,
    }),
    {
      overlayId: overlay.id,
      site: rules.data ?? { quiet: "off", minutes: 10, timeZone: "UTC" },
    },
  );
  return (
    <VerdictList
      verdict={verdict}
      heading={`If a trigger fired now, for you in this browser on ${path}:`}
    />
  );
}

export default function PreviewBar({
  overlay,
  path,
  language,
  onShow,
  onHide,
}: {
  overlay: SiteOverlay;
  path: string;
  language: string | null;
  onShow: (trigger: Trigger) => void;
  /** Takes it off the screen at once (the page can scroll again). */
  onHide: () => void;
}) {
  const { triggers, position } = overlay.settings;
  // Out of the overlay's way: at the bottom when it sits at the top.
  const atTop = !position.startsWith("top");
  // Fired once the page can scroll again.
  const afterScroll = (
    scroll: (then: () => void) => void,
    trigger: Trigger,
  ) => {
    onHide();
    window.setTimeout(() => scroll(() => onShow(trigger)), 30);
  };
  return (
    <div
      role="toolbar"
      aria-label="Overlay preview"
      className={`-translate-x-1/2 fixed left-1/2 z-[70] flex w-max max-w-[calc(100vw-1.5rem)] flex-wrap items-center justify-center gap-1.25 rounded-[calc(var(--fr-radius)+5px)] bg-panel p-1.25 text-foreground text-xs shadow-toolbar ${atTop ? "top-3" : "bottom-20"}`}
    >
      <Button variant="ghost" asChild>
        <Link
          to="/admin/pages/$pageId/edit"
          params={{ pageId: overlay.id }}
          aria-label="Back to the editor"
        >
          <ArrowLeft />
        </Link>
      </Button>
      <span className="flex items-center gap-1.5 px-1 font-medium">
        <Eye className="size-3 text-(--fr-text-muted)" aria-hidden="true" />
        Previewing “{overlay.title}”
      </span>
      {(triggers.load || triggers.countries.length > 0) && (
        <Button variant="secondary" onClick={() => onShow("load")}>
          Open the page
        </Button>
      )}
      {triggers.exitIntent && (
        <Button variant="secondary" onClick={() => onShow("exit")}>
          Leave the page
        </Button>
      )}
      {triggers.delay !== null && (
        <Button variant="secondary" onClick={() => onShow("delay")}>
          Skip the wait
        </Button>
      )}
      {triggers.scroll !== null && (
        <Button
          variant="secondary"
          onClick={() =>
            afterScroll(
              (then) => scrollTo(triggers.scroll ?? 100, then),
              "scroll",
            )
          }
        >
          Scroll to {triggers.scroll}%
        </Button>
      )}
      {triggers.view !== null && (
        <Button
          variant="secondary"
          onClick={() =>
            afterScroll((then) => {
              const target = document.getElementById(triggers.view ?? "");
              if (!target) return then();
              const top =
                target.getBoundingClientRect().top + window.scrollY - 80;
              scrollToTop(Math.max(0, top), then);
            }, "view")
          }
        >
          Scroll to #{triggers.view}
        </Button>
      )}
      {triggers.idle !== null && (
        <Button variant="secondary" onClick={() => onShow("idle")}>
          Skip {triggers.idle}s idle
        </Button>
      )}
      {triggers.visitPages !== null && (
        <Button variant="secondary" onClick={() => onShow("pages")}>
          Reach page {triggers.visitPages}
        </Button>
      )}
      {triggers.siteTime !== null && (
        <Button variant="secondary" onClick={() => onShow("time")}>
          Skip {triggers.siteTime}s on site
        </Button>
      )}
      {triggers.afterForm !== null && (
        <Button variant="secondary" onClick={() => onShow("form")}>
          Send its form
        </Button>
      )}
      {triggers.click !== null && (
        <Button variant="secondary" onClick={() => onShow("anchor")}>
          Click #{triggers.click}
        </Button>
      )}
      <Button variant="secondary" onClick={() => onShow("click")}>
        Open from its link
      </Button>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="secondary">
            <Scale aria-hidden="true" />
            Would it show?
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="max-h-[min(70vh,32rem)] w-80 overflow-y-auto"
          side={atTop ? "bottom" : "top"}
        >
          <Verdict overlay={overlay} path={path} language={language} />
        </PopoverContent>
      </Popover>
    </div>
  );
}
