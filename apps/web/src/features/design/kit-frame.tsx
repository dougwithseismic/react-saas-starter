/*
 * The UI kit's public frame (PRD 108, part C2): what the site's /ui-kit
 * page puts in its iframes. It's the workshop's frame (frame.tsx), for a UI
 * kit component only (`ui:<name>`; `uiKitFrameSearch` drops any other id,
 * which then draws "no workshop"). Those draw from their workshop files
 * alone, so the frame reads nothing private and asks the API for nothing
 * of its own, and anyone may load it. The root route leaves it untracked,
 * and the server serves it as the app's shell with noindex (`appPaths`).
 */
import { useSearch } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { WorkshopFrame } from "./frame";
import { uiKitFramePath } from "./search";

export default function UiKitFramePage(): ReactNode {
  return <WorkshopFrame search={useSearch({ from: uiKitFramePath })} />;
}
