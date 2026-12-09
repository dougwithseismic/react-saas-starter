import type { DataExport } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { dataExportStatus } from "../src/features/data-export/card";
import { dataExportPath } from "../src/features/data-export/queries";

const base: DataExport = {
  id: "exp_1",
  status: "pending",
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  readyAt: null,
  bytes: null,
  fileName: null,
  error: null,
  downloadUrl: null,
};
const state = (current: DataExport | null, emails = false) => ({
  export: current,
  remaining: 3,
  emails,
});

describe("dataExportStatus", () => {
  it("says nothing before the first export", () => {
    expect(dataExportStatus(state(null))).toBeNull();
  });

  it("says it's queued until the worker starts it", () => {
    expect(dataExportStatus(state(base, true))).toBe(
      "Queued. We'll email you when your zip is ready, or it shows here in a minute.",
    );
    expect(dataExportStatus(state(base, false))).toBe(
      "Queued. Your zip shows here in a minute.",
    );
  });

  it("promises the email only when one is sent", () => {
    expect(dataExportStatus(state({ ...base, status: "building" }, true))).toBe(
      "Building your zip. We'll email you when it's ready, or it shows here in a minute.",
    );
    expect(
      dataExportStatus(state({ ...base, status: "building" }, false)),
    ).toBe("Building your zip. It shows here in a minute.");
  });

  it("gives a failed export's reason", () => {
    expect(
      dataExportStatus(
        state({ ...base, status: "failed", error: "It couldn't be built." }),
      ),
    ).toBe("It couldn't be built.");
  });

  it("says when a ready export goes", () => {
    expect(
      dataExportStatus(
        state({ ...base, status: "ready", readyAt: base.createdAt }),
      ),
    ).toMatch(/^Ready just now\. Download it by .+, when it's deleted\.$/);
  });
});

describe("dataExportPath", () => {
  it("is your own export, or an organisation's", () => {
    expect(dataExportPath()).toBe("/api/account/data-export");
    expect(dataExportPath("org_1")).toBe(
      "/api/organizations/org_1/data-export",
    );
  });
});
