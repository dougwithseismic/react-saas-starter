/*
 * The team's presence for the chat bubble (PRD 141, part B): while an
 * admin has the admin open and in view, it says so once a minute, and the
 * bubble says "We're here" for two minutes after. Nothing waits on it and
 * nothing is said if it fails; the next minute tries again.
 */
import { liveChatLimits } from "@repo/contracts";
import { useEffect } from "react";
import { z } from "zod";
import { post } from "../../lib/api";

// When this tab last said so: across remounts of the shell too, so a
// remount (or React's double effect in development) doesn't say it twice.
let last = 0;

export function useTeamHere(on: boolean) {
  useEffect(() => {
    // An admin screen drawn in a frame (Admin → Design) isn't someone
    // looking: the page around it says so already.
    if (!on || window.self !== window.top) return;
    const say = () => {
      if (document.visibilityState !== "visible") return;
      // Coming back to the tab says so at once, but not over and over.
      if (Date.now() - last < liveChatLimits.hereEveryMs / 2) return;
      last = Date.now();
      void post("/api/admin/support/here", z.null()).catch(() => {});
    };
    say();
    const timer = window.setInterval(say, liveChatLimits.hereEveryMs);
    document.addEventListener("visibilitychange", say);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", say);
    };
  }, [on]);
}
