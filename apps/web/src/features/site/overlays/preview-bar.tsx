/*
 * The admin's bar on "Preview on page" (PRD 88, part A): the draft opens at
 * once, and this fires its triggers by hand, so each opening can be seen as
 * visitors will see it: heading to leave, the wait skipped, the page
 * scrolled to its point, or a click on its link. Loaded only for a preview.
 */
import type { SiteOverlay } from "@repo/contracts";
import { Button } from "@repo/ui";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Eye } from "lucide-react";
import { prefersReducedMotion } from "../kit/motion";

type Trigger = "click" | "exit" | "delay" | "scroll";

/** Scrolls the page to a share of its height, then runs `then`. */
function scrollTo(percent: number, then: () => void) {
  const room = document.documentElement.scrollHeight - window.innerHeight;
  const top = Math.max(0, Math.round((room * percent) / 100));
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

export default function PreviewBar({
  overlay,
  onShow,
  onHide,
}: {
  overlay: SiteOverlay;
  onShow: (trigger: Trigger) => void;
  /** Takes it off the screen at once (the page can scroll again). */
  onHide: () => void;
}) {
  const { triggers, position } = overlay.settings;
  // Out of the overlay's way: at the bottom when it sits at the top.
  const atTop = !position.startsWith("top");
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
          onClick={() => {
            const at = triggers.scroll ?? 100;
            onHide();
            // Once the page can scroll again.
            window.setTimeout(() => scrollTo(at, () => onShow("scroll")), 30);
          }}
        >
          Scroll to {triggers.scroll}%
        </Button>
      )}
      <Button variant="secondary" onClick={() => onShow("click")}>
        Open from its link
      </Button>
    </div>
  );
}
