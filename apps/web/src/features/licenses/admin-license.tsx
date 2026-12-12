/*
 * One license key (Admin → Store → Licenses → a key, PRD 150, part A): its
 * status, product, order and buyer, its limit and expiry, when an app last
 * checked it, and each activation, with what an admin can do: disable it
 * (every check then answers `disabled`) and turn it back on, and remove an
 * activation to free its place. A refunded key stays refunded. Viewers
 * read it and change nothing; the server checks again either way. Part B:
 * a plan's key names its workspace and the plan giving it instead.
 */
import {
  type AdminLicense,
  type AdminLicenseChange,
  adminLicenseChangeSchema,
  plans,
} from "@repo/contracts";
import {
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, Ban, Power, X } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, problemOf, remove } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { orderTime } from "../store/admin/orders";
import { useReadOnly } from "../store/admin/shared";
import { adminLicenseOptions, refreshLicenses } from "./queries";
import {
  activationsText,
  CopyKey,
  expiryText,
  KeyText,
  LicenseStatusBadge,
  licenseDay,
} from "./shared";

const at = encodeURIComponent;

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right text-foreground tabular-nums">
        {children}
      </span>
    </div>
  );
}

/** An admin's change: the page shows the answer, the lists read again. */
function useLicenseChange(license: AdminLicense) {
  return useMutation({
    mutationFn: (
      change:
        | { kind: "disable" | "enable" }
        | { kind: "remove"; activationId: string },
    ) =>
      change.kind === "remove"
        ? remove(
            `/api/admin/store/licenses/${at(license.id)}/activations/${at(change.activationId)}`,
            adminLicenseChangeSchema,
          )
        : post(
            `/api/admin/store/licenses/${at(license.id)}/${change.kind}`,
            adminLicenseChangeSchema,
          ),
    onSuccess: (change: AdminLicenseChange) => {
      queryClient.setQueryData(
        adminLicenseOptions(license.id).queryKey,
        change.license,
      );
      refreshLicenses();
      toast.success(change.message);
    },
    onError: (error) => toast.error(problemOf(error)),
  });
}

type LicenseInstance = AdminLicense["instances"][number];
const instanceCol = createDataTableColumnHelper<LicenseInstance>();

function Activations({
  license,
  readOnly,
}: {
  license: AdminLicense;
  readOnly: boolean;
}) {
  const change = useLicenseChange(license);
  const removing =
    change.isPending && change.variables.kind === "remove"
      ? change.variables.activationId
      : null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: change.mutate is stable per mutation hook
  const columns = useMemo(
    () => [
      instanceCol.accessor("name", {
        header: "Name",
        cell: ({ row }) => {
          const instance = row.original;
          return (
            <span className="grid min-w-0 max-w-96">
              <span className="truncate font-[550] text-foreground">
                {instance.name}
              </span>
              {instance.deactivatedAt && (
                <span className="truncate text-(--fr-text-muted) text-[11px]">
                  {instance.removedBy
                    ? `Removed by ${instance.removedBy.name}`
                    : "Deactivated by the app"}{" "}
                  {orderTime(instance.deactivatedAt)}
                </span>
              )}
            </span>
          );
        },
      }),
      instanceCol.accessor("activatedAt", {
        header: "Activated",
        cell: (info) => (
          <span className="whitespace-nowrap text-(--fr-text-muted) tabular-nums">
            {orderTime(info.getValue())}
          </span>
        ),
      }),
      instanceCol.display({
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const instance = row.original;
          return (
            <div className="flex justify-end">
              {instance.deactivatedAt ? (
                <Badge variant="outline">Inactive</Badge>
              ) : readOnly ? (
                <Badge variant="success">Active</Badge>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={removing === instance.id}
                  disabled={change.isPending}
                  aria-label={`Remove ${instance.name}`}
                  onClick={() =>
                    change.mutate({
                      kind: "remove",
                      activationId: instance.id,
                    })
                  }
                >
                  <X />
                  Remove
                </Button>
              )}
            </div>
          );
        },
      }),
    ],
    [readOnly, removing, change.isPending],
  );

  return (
    <SettingsCard
      title="Activations"
      description="Each device or install an app activated this key on. Removing one frees its place; that app's next check answers that it's no longer active."
    >
      {license.instances.length === 0 ? (
        <p className="text-muted-foreground">
          No app has activated this key yet.
        </p>
      ) : (
        <DataTable
          data={license.instances}
          columns={columns}
          getRowId={(instance) => instance.id}
          ariaLabel="Activations"
          pageSize={10}
          hideFooterWhenSinglePage
          dense
        />
      )}
    </SettingsCard>
  );
}

export default function AdminLicensePage() {
  const { licenseId } = useParams({ from: "/admin/store/licenses/$licenseId" });
  const readOnly = useReadOnly();
  const query = useQuery(adminLicenseOptions(licenseId));
  const license = query.data;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button
          asChild
          variant="ghost"
          size="icon"
          aria-label="All license keys"
        >
          <Link to="/admin/store/licenses">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          {license ? `License key for ${license.product.title}` : "License key"}
        </h1>
        {license && (
          <span className="max-sm:hidden">
            <LicenseStatusBadge status={license.status} />
          </span>
        )}
        <span className="flex-1" />
        {license && !readOnly && license.status !== "refunded" && (
          <StatusAction license={license} />
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-240 gap-5 px-5 pt-6 pb-20">
          {query.isError ? (
            <QueryError error={query.error} retry={() => query.refetch()} />
          ) : !license ? (
            <Loading />
          ) : (
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <div className="grid min-w-0 gap-5">
                <SettingsCard title="Key">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <KeyText value={license.key} className="text-[14px]" />
                    {!license.key.startsWith("•") && (
                      <CopyKey value={license.key} label="Copy the key" />
                    )}
                  </div>
                  <div className="grid gap-1.5 border-(--fr-card-border) border-t pt-3">
                    <Row label="Status">
                      <LicenseStatusBadge status={license.status} />
                    </Row>
                    <Row label="Activations">
                      {activationsText(license.activations)}
                    </Row>
                    <Row label="Expiry">
                      {expiryText(license.expiresAt, license.source === "plan")}
                    </Row>
                    <Row label="Last checked">
                      {license.checkedAt
                        ? orderTime(license.checkedAt)
                        : "Never"}
                    </Row>
                    {license.disabledAt && (
                      <Row label="Disabled">
                        {orderTime(license.disabledAt)}
                      </Row>
                    )}
                    {license.revokedAt && (
                      <Row label="Refunded">{orderTime(license.revokedAt)}</Row>
                    )}
                  </div>
                </SettingsCard>
                <Activations license={license} readOnly={readOnly} />
              </div>
              <div className="grid min-w-0 gap-5">
                {license.organization ? (
                  <SettingsCard title="Plan">
                    <div className="grid gap-1.5">
                      <Row label="Plan">
                        {license.plan
                          ? plans[license.plan].name
                          : `${license.product.title}, ended`}
                      </Row>
                      <Row label="Workspace">
                        <Link
                          to="/admin/organisations"
                          search={{ selected: license.organization.id }}
                          className="hover:underline"
                        >
                          {license.organization.name}
                        </Link>
                      </Row>
                      <Row label="Issued">{licenseDay(license.createdAt)}</Row>
                    </div>
                    <p className="border-(--fr-card-border) border-t pt-3 text-muted-foreground">
                      It works while the workspace's subscription gives a plan
                      with license keys, past due included, and stops when it
                      ends.
                    </p>
                  </SettingsCard>
                ) : license.order ? (
                  <SettingsCard title="Sale">
                    <div className="grid gap-1.5">
                      <Row label="Product">
                        {license.product.id ? (
                          <Link
                            to="/admin/store/products/$productId"
                            params={{ productId: license.product.id }}
                            className="hover:underline"
                          >
                            {license.product.title}
                          </Link>
                        ) : (
                          license.product.title
                        )}
                      </Row>
                      <Row label="Order">
                        <Link
                          to="/admin/store/orders/$orderId"
                          params={{ orderId: license.order.id }}
                          className="hover:underline"
                        >
                          #{license.order.number}
                        </Link>
                      </Row>
                      <Row label="Issued">{licenseDay(license.createdAt)}</Row>
                    </div>
                    <div className="grid gap-0.5 border-(--fr-card-border) border-t pt-3">
                      <span className="font-[550] text-foreground">
                        {license.buyer.name ?? "No name"}
                      </span>
                      {license.buyer.email && (
                        <span className="truncate text-muted-foreground">
                          {license.buyer.email}
                        </span>
                      )}
                      <span className="text-(--fr-text-muted)">
                        {license.buyer.userId
                          ? "Has an account"
                          : "Checked out as a guest"}
                      </span>
                    </div>
                  </SettingsCard>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Disable, or turn back on: a disabled key answers `disabled` to every check. */
function StatusAction({ license }: { license: AdminLicense }) {
  const change = useLicenseChange(license);
  const disabled = license.status === "disabled" || !!license.disabledAt;
  return disabled ? (
    <Button
      size="sm"
      variant="secondary"
      loading={change.isPending}
      onClick={() => change.mutate({ kind: "enable" })}
    >
      <Power />
      Turn back on
    </Button>
  ) : (
    <Button
      size="sm"
      variant="secondary"
      loading={change.isPending}
      onClick={() => change.mutate({ kind: "disable" })}
    >
      <Ban />
      Disable
    </Button>
  );
}
