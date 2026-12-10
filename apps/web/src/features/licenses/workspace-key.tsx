/*
 * A workspace's plan key (PRD 150, part B), on Account → Billing: the key
 * with Copy, its status, the plan giving it, its activations and the
 * devices or installs it's active on, the way Account → Orders shows a
 * product's key. Owners and admins deactivate one to free its place; every
 * member reads it. A workspace whose plan gives no key reads which plans
 * do, and nothing shows while none does. The read-only demo account sees
 * other workspaces' keys cut to their last group; the server does that.
 */
import {
  plans,
  type WorkspaceLicense,
  workspaceLicenseChangeSchema,
} from "@repo/contracts";
import { Button, Panel, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { problemOf, remove } from "../../lib/api";
import { formatDate } from "../billing/copy";
import { workspaceLicenseOptions } from "./queries";
import {
  activationsText,
  CopyKey,
  expiryText,
  KeyText,
  LicenseStatusBadge,
} from "./shared";

const listed = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export function WorkspaceLicensePanel({
  organizationId,
  readOnly = false,
}: {
  organizationId: string;
  /** The read-only demo account: reads the key, deactivates nothing. */
  readOnly?: boolean;
}) {
  const query = useQuery(workspaceLicenseOptions(organizationId));
  const answer = query.data;
  if (!answer || (!answer.license && answer.plans.length === 0)) return null;
  const { license } = answer;
  if (!license)
    return (
      <Panel title="License key">
        <p>
          {listed(answer.plans.map((plan) => plans[plan].name))}{" "}
          {answer.plans.length === 1 ? "comes" : "come"} with a license key for
          the app. Subscribe to {answer.plans.length === 1 ? "it" : "one"} and
          the key shows here.
        </p>
      </Panel>
    );
  return (
    <Panel title="License key">
      <KeyDetails
        license={license}
        organizationId={organizationId}
        canManage={answer.canManage && !readOnly}
      />
    </Panel>
  );
}

function KeyDetails({
  license,
  organizationId,
  canManage,
}: {
  license: WorkspaceLicense;
  organizationId: string;
  canManage: boolean;
}) {
  const client = useQueryClient();
  const masked = license.key.startsWith("•");
  const deactivate = useMutation({
    mutationFn: (activationId: string) =>
      remove(
        `/api/organizations/${encodeURIComponent(organizationId)}/billing/license/activations/${encodeURIComponent(activationId)}`,
        workspaceLicenseChangeSchema,
      ),
    onSuccess: (change) => {
      client.setQueryData(
        workspaceLicenseOptions(organizationId).queryKey,
        (current) => current && { ...current, license: change.license },
      );
      toast.success(change.message);
    },
    onError: (error) => toast.error(problemOf(error)),
  });
  const plan = license.plan ? plans[license.plan].name : license.product;
  return (
    <div className="grid gap-3">
      <div className="grid gap-1">
        <span className="flex flex-wrap items-center justify-between gap-2">
          <KeyText value={license.key} className="text-[13px]" />
          {!masked && (
            <CopyKey value={license.key} label="Copy the license key" />
          )}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-(--fr-text-muted)">
          {license.status !== "active" && (
            <LicenseStatusBadge status={license.status} />
          )}
          <span>{plan}</span>
          <span>· {activationsText(license.activations)}</span>
          <span>· {expiryText(license.expiresAt, true)}</span>
        </span>
      </div>
      <p className="helper">
        {license.status === "active"
          ? "Paste the key into the app to activate it. It works while the plan does."
          : license.status === "expired"
            ? "The plan that gave this key has ended, so it no longer works. Subscribe again and it works as before."
            : "This key has been turned off. Contact us if you need it back."}
      </p>
      {license.instances.length > 0 && (
        <div>
          {license.instances.map((instance) => (
            <div className="row" key={instance.id}>
              <div className="min-w-0">
                <b className="block truncate">{instance.name}</b>
                <p>Activated {formatDate(instance.activatedAt)}</p>
              </div>
              {canManage && (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={
                    deactivate.isPending && deactivate.variables === instance.id
                  }
                  disabled={deactivate.isPending}
                  aria-label={`Deactivate ${instance.name}`}
                  onClick={() => deactivate.mutate(instance.id)}
                >
                  <X />
                  Deactivate
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      {license.instances.length > 0 && !canManage && (
        <p className="helper">
          Only owners and admins can deactivate the key on a device.
        </p>
      )}
    </div>
  );
}
