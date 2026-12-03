/*
 * A CSV export's button in the workshop (PRD 108, part C1, and PRD 114): an
 * admin's download link, as the UI kit's button and as the app's own, and
 * the read-only demo's disabled button that says why. Each state's session
 * is seeded, so nothing asks the server, and nothing downloads from here.
 */
import { workshop } from "@repo/ui/workshop";
import { FileDown } from "lucide-react";
import { sessionKey } from "../auth/queries";
import { SeededQueries } from "../design/feature-frames";
import { ExportLink } from "./export-link";

const signedIn = (role: string) => ({
  session: { id: "session_workshop" },
  user: { id: "user_workshop", role },
});

const label = (
  <>
    <FileDown />
    Export CSV
  </>
);
const kit = {
  href: "/api/admin/audience/subscribers/export",
  buttonClassName: "gap-1.5 px-2",
  children: label,
};
const own = {
  href: "/api/organizations/org_workshop/audit.csv",
  className: "button secondary",
  children: "Export CSV",
};

export default {
  ExportLink: workshop(ExportLink, {
    frame: (children, state) => (
      <SeededQueries
        seed={[
          [
            sessionKey,
            signedIn(state.startsWith("readOnly") ? "viewer" : "admin"),
          ],
        ]}
      >
        {children}
      </SeededQueries>
    ),
    states: {
      default: kit,
      hint: { ...kit, hint: "Download these as CSV" },
      ownButton: own,
      readOnly: kit,
      readOnlyOwnButton: own,
    },
  }),
};
