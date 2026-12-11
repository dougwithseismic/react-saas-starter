/*
 * The note an event or booking block shows on the canvas for whoever
 * designs the page (PRD 155, PRD 156 part D): what it stands in for, and
 * the warning when what it shows is hidden from visitors.
 */
import { workshop } from "@repo/ui/workshop";
import { onSiteInset } from "../../design/feature-frames";
import { EventNote } from "./shared";

export default {
  EventNote: workshop(EventNote, {
    frame: onSiteInset,
    states: {
      default: {
        children:
          "This shows a sample booking type. Put it on the Booking type page to show each type there.",
      },
      warning: {
        warn: true,
        children:
          "Intro call is hidden: visitors can't open its page or book it.",
      },
    },
  }),
};
