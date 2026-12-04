/*
 * Admin → Newsletter's tabs in the workshop: the links between its pages
 * (posts, sending, growing it, importing and the podcast), each with its
 * own address.
 */
import { workshop } from "@repo/ui/workshop";
import { NewsletterTabs } from "./shared";

export default {
  NewsletterTabs: workshop(NewsletterTabs, {
    states: {
      default: { current: "/admin/newsletter" },
      sending: { current: "/admin/newsletter/sending" },
      podcast: { current: "/admin/newsletter/podcast" },
    },
  }),
};
