import { DataExportCard } from "../data-export/card";
import { dataExportPath } from "../data-export/queries";

/** Your data (PRD 71): a copy of everything held about you. */
export function PrivacyTab({ readOnly }: { readOnly: boolean }) {
  return (
    <div className="grid gap-4">
      <DataExportCard
        path={dataExportPath()}
        title="Download my data"
        description="A zip of everything we hold about you: your profile, sign-ins and devices, workspaces, consents, affiliate records and analytics, as JSON and CSV. Passwords and other secrets are left out."
        askLabel="Ask for my data"
        disabled={readOnly}
      />
    </div>
  );
}
