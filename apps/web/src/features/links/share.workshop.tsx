/*
 * The Share button in the workshop (PRD 148, part B): as it sits in an
 * admin header, for a page, a product and a course, as the read-only demo
 * sees it, and disabled. Its session is seeded and its dialog only asks
 * the server when it opens, so drawing it asks nothing.
 */
import { workshop } from "@repo/ui/workshop";
import { sessionKey } from "../auth/queries";
import { SeededQueries } from "../design/feature-frames";
import { ShareButton } from "./share";

const signedIn = (role: string) => ({
  session: { id: "session_workshop" },
  user: { id: "user_workshop", role },
});

export default {
  ShareButton: workshop(ShareButton, {
    frame: (children, state) => (
      <SeededQueries
        seed={[
          [sessionKey, signedIn(state === "readOnly" ? "viewer" : "admin")],
        ]}
      >
        <div className="flex items-center gap-2">{children}</div>
      </SeededQueries>
    ),
    states: {
      default: { kind: "page", id: "page_workshop", title: "Spring menu" },
      product: { kind: "product", id: "product_workshop", title: "Tote bag" },
      course: {
        kind: "course",
        id: "course_workshop",
        title: "Pricing for founders",
      },
      readOnly: { kind: "page", id: "page_workshop", title: "Spring menu" },
      disabled: {
        kind: "page",
        id: "page_workshop",
        title: "Spring menu",
        disabled: true,
      },
    },
  }),
};
