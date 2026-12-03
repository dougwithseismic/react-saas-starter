import { shipWidths } from "@repo/contracts";
import { z } from "zod";

/*
 * A review board's address (PRD 112, part A): the width and how the two
 * sides are shown are kept, so a reload or a shared link opens the same
 * view. `shoot` asks the board to take the screenshots it's missing, as a
 * new board or version opens; the board drops it once it starts.
 */
export const reviewBoardPagePath = "/admin/design/boards/$boardId";

/** Side by side, or a slider that wipes between them. */
export const shipModes = ["side", "slider"] as const;
export type ShipMode = (typeof shipModes)[number];

export const reviewBoardSearch = z.object({
  shoot: z.boolean().optional().catch(undefined),
  width: z.coerce
    .number()
    .pipe(z.literal(shipWidths))
    .optional()
    .catch(undefined),
  mode: z.enum(shipModes).optional().catch(undefined),
});
export type ReviewBoardSearch = z.infer<typeof reviewBoardSearch>;
