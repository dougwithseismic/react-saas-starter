/*
 * A translation's status in the workshop: the label the Languages panels of
 * pages, answers, courses and glossary terms show for each language.
 */
import { workshop } from "@repo/ui/workshop";
import { TranslationStatus } from "./page-translations";

export default {
  TranslationStatus: workshop(TranslationStatus, {
    states: {
      // No translation yet.
      default: {},
      draft: {
        translation: { status: "draft", hasUnpublishedChanges: false },
      },
      published: {
        translation: { status: "published", hasUnpublishedChanges: false },
      },
      edited: {
        translation: { status: "published", hasUnpublishedChanges: true },
      },
    },
  }),
};
