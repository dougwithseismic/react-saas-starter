/*
 * Event designs (PRD 155, part C): a site draws its events' pages with
 * several designs, and each event picks one. The designs themselves are
 * the general ones (`./designs.ts`): the Event page (`events/event`) is the
 * first, and the others live under it (`events/event/<name>`). What's the
 * event's own is here: how an event that chose a design is listed, part
 * B's starting designs, and a series' date taking its later dates with it.
 */
import { z } from "zod";
import {
  type DesignStarter,
  designChoiceSchema,
  designChosenSchema,
  designListSchemaFor,
} from "./designs.js";
import { eventStartingDesigns } from "./site-template/pages/event-designs.js";

/**
 * What New design can start as besides the default: part B's workshop
 * with a big date and conference with speakers first.
 */
export const eventDesignStarters: readonly DesignStarter[] =
  eventStartingDesigns;

/** An event an admin chose a design for, as the Designs tab names it. */
export const eventDesignUserSchema = z.object({
  id: z.string(),
  title: z.string(),
  startsAt: z.string(),
  timeZone: z.string(),
});
export type EventDesignUser = z.infer<typeof eventDesignUserSchema>;

/** The events that chose each design are its `events`, soonest first. */
const eventDesigns = designListSchemaFor("events", eventDesignUserSchema);
export const eventDesignSchema = eventDesigns.design;
export type EventDesign = z.infer<typeof eventDesignSchema>;
export const eventDesignListSchema = eventDesigns.list;
export type EventDesignList = z.infer<typeof eventDesignListSchema>;
export const eventDesignDeletedSchema = eventDesigns.deleted;

/**
 * An event's design, or null for the default. A date of a series can take
 * the dates after it with it, and the ones the series adds later.
 */
export const eventDesignChoiceSchema = designChoiceSchema.extend({
  following: z.boolean().default(false),
});
export type EventDesignChoice = z.input<typeof eventDesignChoiceSchema>;

/** An event's design as chosen, and how many dates took it. */
export const eventDesignChosenSchema = designChosenSchema.extend({
  dates: z.number().int(),
});
export type EventDesignChosen = z.infer<typeof eventDesignChosenSchema>;
