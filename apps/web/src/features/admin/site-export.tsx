/*
 * Admin → Site settings → Export (PRD 134): everything the site owns as
 * one zip (part B), asked for here, built off the request and emailed to
 * the admin who asked, and the four lists (part A) one at a time, as
 * they're on their own screens. Admins only: the read-only demo is refused
 * both, so its buttons are off and say why, and the zip's state isn't even
 * read for it.
 */
import {
  type SiteExportKind,
  siteExportPaths,
  siteZipPath,
} from "@repo/contracts";
import { SettingsCard } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { sessionOptions } from "../auth/queries";
import { DataExportCard } from "../data-export/card";
import { ExportLink, readOnlyExportHint, useReadOnly } from "./export-link";

const lists: { kind: SiteExportKind; label: string }[] = [
  { kind: "orders", label: "Orders" },
  { kind: "customers", label: "Customers" },
  { kind: "students", label: "Students" },
  { kind: "members", label: "Community members" },
];

export function SiteExportCards() {
  const session = useQuery(sessionOptions);
  const readOnly = useReadOnly();
  return (
    <>
      <div data-find="export">
        <DataExportCard
          path={siteZipPath}
          title="Everything"
          description={
            readOnly
              ? readOnlyExportHint
              : "One zip of the whole business: orders, customers, students and members, your products, courses with every lesson's words, pages, newsletter posts and subscribers, affiliates and commissions, community posts and support conversations. Sample content is left out. We email you when it's ready."
          }
          askLabel="Export everything"
          refused={!session.data || readOnly}
        />
      </div>
      <SettingsCard
        title="One list at a time"
        description="Each as a spreadsheet, built as you download it."
      >
        <div className="flex flex-wrap gap-2">
          {lists.map((list) => (
            <ExportLink key={list.kind} href={siteExportPaths[list.kind]}>
              <Download />
              {list.label}
            </ExportLink>
          ))}
        </div>
      </SettingsCard>
    </>
  );
}
