/*
 * The door page's address (PRD 147, part C1): which of Scan, Find and Sell
 * is open, so a reload or a shared link keeps it.
 */
import { z } from "zod";

export const doorTabs = ["scan", "find", "sell"] as const;
export type DoorTab = (typeof doorTabs)[number];

export const doorSearch = z.object({
  tab: z.enum(doorTabs).optional().catch(undefined),
});
