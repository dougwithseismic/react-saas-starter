/*
 * Admin → Site settings → Export (PRD 134): everything the site owns as
 * one zip (part B), asked for here, built off the request and emailed to
 * the admin who asked, and the four lists (part A) one at a time, as
 * they're on their own screens. Admins only: the read-only demo is refused
 * both, so its buttons are off and say why, and the zip's state isn't even
 * read for it.
 */
import {
  type DataExportState,
  dataExportBuilding,
  type SiteExportKind,
  siteExportPaths,
  siteZipPath,
} from "@repo/contracts";
import { SettingsCard } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { sessionOptions } from "../auth/queries";
import { DataExportCard, dataExportStatus } from "../data-export/card";
import { ExportLink, readOnlyExportHint, useReadOnly } from "./export-link";

const lists: { kind: SiteExportKind; label: string }[] = [
  { kind: "orders", label: "Orders" },
  { kind: "customers", label: "Customers" },
  { kind: "students", label: "Students" },
  { kind: "members", label: "Community members" },
];

/**
 * The site's zip is every admin's, but only whoever asked gets the email:
 * the card says who that is, or nothing about email when it can't.
 */
export function siteExportStatus(state: DataExportState) {
  const current = state.export;
  if (!current || !dataExportBuilding(current)) return dataExportStatus(state);
  const who = current.requestedBy;
  const later = "it shows here in a minute.";
  if (current.status === "pending")
    return who
      ? state.emails
        ? `Queued by ${who}. They'll get an email when it's ready, or ${later}`
        : `Queued by ${who}. It shows here in a minute.`
      : "Queued. It shows here in a minute.";
  return who
    ? state.emails
      ? `Building the zip ${who} asked for. They'll get an email when it's ready, or ${later}`
      : `Building the zip ${who} asked for. It shows here in a minute.`
    : "Building the zip. It shows here in a minute.";
}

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
              : "One zip of the whole business: orders, customers, students and members, your products, courses with every lesson's words, pages, newsletter posts and subscribers, affiliates and commissions, community posts and support conversations. Sample content and private details are left out. Whoever asks gets an email when it's ready."
          }
          askLabel="Export everything"
          refused={!session.data || readOnly}
          statusOf={siteExportStatus}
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
