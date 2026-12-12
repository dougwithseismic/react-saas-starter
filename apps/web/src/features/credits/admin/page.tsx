/*
 * Admin → Credits (PRD 169): circulating credit KPIs, workspace balances
 * with audited manual credit adjustments, and the global credit ledger.
 */
import {
  type AdminCreditLedgerEntry,
  type AdminCreditWorkspace,
  adminCreditAdjustInputSchema,
  type CreditLedgerKind,
  creditLedgerKindLabels,
  formatCredits,
  plans,
} from "@repo/contracts";
import {
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Coins, SlidersHorizontal } from "lucide-react";
import { type FormEvent, useId, useMemo, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { problemOf } from "../../../lib/api";
import { relativeTime } from "../../account/shared";
import { ListToolbar, Tile } from "../../admin/list";
import { useReadOnly } from "../../store/admin/shared";
import { adminCreditsOptions, useAdjustCredits } from "../queries";

const workspaceColumn = createDataTableColumnHelper<AdminCreditWorkspace>();
const ledgerColumn = createDataTableColumnHelper<AdminCreditLedgerEntry>();

function kindBadgeVariant(
  kind: CreditLedgerKind,
): "success" | "tint" | "neutral" | "warning" | "destructive" {
  switch (kind) {
    case "topup":
    case "refund":
      return "success";
    case "grant":
      return "tint";
    case "debit":
      return "neutral";
    case "adjustment":
      return "warning";
    case "expire":
      return "destructive";
  }
}

function AdjustCreditsDialog({
  workspace,
  open,
  onOpenChange,
  readOnly,
}: {
  workspace: AdminCreditWorkspace;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  readOnly: boolean;
}) {
  const deltaId = useId();
  const reasonId = useId();
  const [deltaRaw, setDeltaRaw] = useState("500");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const adjust = useAdjustCredits();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (readOnly) return;
    const parsedDelta = Number(deltaRaw.trim());
    const parsed = adminCreditAdjustInputSchema.safeParse({
      organizationId: workspace.organizationId,
      delta: parsedDelta,
      reason,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check your input");
      return;
    }
    setError(null);
    adjust.mutate(parsed.data, {
      onSuccess: (res) => {
        toast.success(
          `Adjusted ${workspace.organizationName} to ${formatCredits(res.balance)}`,
        );
        onOpenChange(false);
      },
      onError: (err) => {
        const message = problemOf(err);
        setError(message);
        toast.error(message);
      },
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Adjust credits</DialogTitle>
        <DialogDescription>
          Grant or deduct credits for <b>{workspace.organizationName}</b>{" "}
          (current balance: {formatCredits(workspace.balance)}). Every manual
          adjustment is recorded in the credit ledger and audit log.
        </DialogDescription>
        <form className="grid gap-3" onSubmit={submit}>
          <Field
            label="Credit delta"
            htmlFor={deltaId}
            hint="Use a positive number to grant credits (e.g. 500) or a negative number to deduct (e.g. -100)."
          >
            <Input
              id={deltaId}
              type="number"
              step={1}
              value={deltaRaw}
              onChange={(event) => setDeltaRaw(event.target.value)}
              disabled={readOnly || adjust.isPending}
              required
            />
          </Field>
          <Field
            label="Reason"
            htmlFor={reasonId}
            hint="Shown in the workspace's credit ledger."
          >
            <Input
              id={reasonId}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Support goodwill grant"
              maxLength={300}
              disabled={readOnly || adjust.isPending}
              required
            />
          </Field>
          {error && (
            <p className="feedback error" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="submit"
              disabled={readOnly}
              loading={adjust.isPending}
            >
              Apply adjustment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminCreditsPage() {
  const readOnly = useReadOnly();
  const query = useQuery(adminCreditsOptions);
  const [tab, setTab] = useState<"workspaces" | "ledger">("workspaces");
  const [adjusting, setAdjusting] = useState<AdminCreditWorkspace | null>(null);

  const workspaceColumns = useMemo(
    () => [
      workspaceColumn.accessor("organizationName", {
        header: "Workspace",
        cell: (info) => (
          <div className="grid gap-0.5">
            <span className="font-medium text-foreground">
              {info.getValue()}
            </span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {info.row.original.organizationId}
            </span>
          </div>
        ),
      }),
      workspaceColumn.accessor("plan", {
        header: "Plan",
        cell: (info) => (
          <Badge variant="neutral">{plans[info.getValue()].name}</Badge>
        ),
      }),
      workspaceColumn.accessor("balance", {
        header: "Balance",
        cell: (info) => (
          <div className="flex items-center gap-1.5">
            <span className="font-medium text-foreground tabular-nums">
              {info.getValue().toLocaleString("en-GB")}
            </span>
            {info.row.original.lowBalance && (
              <Badge variant="warning">Low</Badge>
            )}
          </div>
        ),
      }),
      workspaceColumn.accessor("lifetimeGranted", {
        header: "Lifetime granted",
        cell: (info) => (
          <span className="text-muted-foreground tabular-nums">
            {info.getValue().toLocaleString("en-GB")}
          </span>
        ),
      }),
      workspaceColumn.accessor("lifetimeSpent", {
        header: "Lifetime spent",
        cell: (info) => (
          <span className="text-muted-foreground tabular-nums">
            {info.getValue().toLocaleString("en-GB")}
          </span>
        ),
      }),
      workspaceColumn.accessor("updatedAt", {
        header: "Updated",
        cell: (info) => {
          const val = info.getValue();
          return (
            <span className="whitespace-nowrap text-[11px] text-muted-foreground">
              {val ? relativeTime(val) : "Never"}
            </span>
          );
        },
      }),
      workspaceColumn.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: (info) => (
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="outline"
              disabled={readOnly}
              onClick={() => setAdjusting(info.row.original)}
            >
              <SlidersHorizontal className="size-3" />
              Adjust credits
            </Button>
          </div>
        ),
      }),
    ],
    [readOnly],
  );

  const ledgerColumns = useMemo(
    () => [
      ledgerColumn.accessor("createdAt", {
        header: "When",
        cell: (info) => (
          <span className="whitespace-nowrap text-[11px] text-muted-foreground">
            {relativeTime(info.getValue())}
          </span>
        ),
      }),
      ledgerColumn.accessor("organizationName", {
        header: "Workspace",
        cell: (info) => (
          <span className="font-medium text-foreground">{info.getValue()}</span>
        ),
      }),
      ledgerColumn.accessor("kind", {
        header: "Type",
        cell: (info) => {
          const kind = info.getValue();
          return (
            <Badge variant={kindBadgeVariant(kind)}>
              {creditLedgerKindLabels[kind]}
            </Badge>
          );
        },
      }),
      ledgerColumn.accessor("delta", {
        header: "Delta",
        cell: (info) => {
          const delta = info.getValue();
          const positive = delta > 0;
          return (
            <span
              className={
                positive
                  ? "whitespace-nowrap font-medium text-success tabular-nums"
                  : "whitespace-nowrap font-medium text-foreground tabular-nums"
              }
            >
              {positive
                ? `+${delta.toLocaleString("en-GB")}`
                : delta.toLocaleString("en-GB")}
            </span>
          );
        },
      }),
      ledgerColumn.accessor("balanceAfter", {
        header: "Balance after",
        cell: (info) => (
          <span className="whitespace-nowrap text-muted-foreground tabular-nums">
            {info.getValue().toLocaleString("en-GB")}
          </span>
        ),
      }),
      ledgerColumn.accessor("reason", {
        header: "Reason",
        cell: (info) => (
          <span className="text-foreground">{info.getValue()}</span>
        ),
      }),
    ],
    [],
  );

  const data = query.data;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Credits" total={data?.workspaces.length} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-260 gap-6 px-5 pt-7 pb-20">
          {query.isError ? (
            <QueryError error={query.error} retry={() => query.refetch()} />
          ) : query.isPending || !data ? (
            <Loading />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <Tile
                  label="Circulating credits"
                  value={data.kpis.circulatingCredits.toLocaleString("en-GB")}
                />
                <Tile
                  label="Granted (30d)"
                  value={data.kpis.granted30d.toLocaleString("en-GB")}
                />
                <Tile
                  label="Spent (30d)"
                  value={data.kpis.spent30d.toLocaleString("en-GB")}
                />
                <Tile
                  label="Low-balance workspaces"
                  value={data.kpis.lowBalanceWorkspaces}
                />
              </div>

              <Tabs
                value={tab}
                onValueChange={(value) =>
                  setTab(value === "ledger" ? "ledger" : "workspaces")
                }
              >
                <TabsList className="mb-4">
                  <TabsTrigger value="workspaces">
                    Workspaces ({data.workspaces.length})
                  </TabsTrigger>
                  <TabsTrigger value="ledger">
                    Ledger ({data.recentLedger.length})
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="workspaces">
                  {data.workspaces.length === 0 ? (
                    <EmptyState
                      icon={<Coins />}
                      title="No workspaces yet"
                      description="Workspaces appear here as organisations are created and receive monthly plan allowances or prepaid top-ups."
                    />
                  ) : (
                    <DataTable
                      data={data.workspaces}
                      columns={workspaceColumns}
                      getRowId={(row) => row.organizationId}
                      pageSize={10}
                      ariaLabel="Workspace credit balances"
                      searchPlaceholder="Search workspaces by name, ID, or plan…"
                      globalFilterFn={(row, queryText) =>
                        row.organizationName
                          .toLowerCase()
                          .includes(queryText) ||
                        row.organizationId.toLowerCase().includes(queryText) ||
                        plans[row.plan].name.toLowerCase().includes(queryText)
                      }
                    />
                  )}
                </TabsContent>

                <TabsContent value="ledger">
                  {data.recentLedger.length === 0 ? (
                    <EmptyState
                      icon={<Coins />}
                      title="No credit transactions yet"
                      description="Monthly grants, prepaid top-ups, debits, refunds, and manual adjustments appear here."
                    />
                  ) : (
                    <DataTable
                      data={data.recentLedger}
                      columns={ledgerColumns}
                      getRowId={(row) => row.id}
                      pageSize={10}
                      ariaLabel="Global credit ledger"
                      searchPlaceholder="Search ledger by workspace, reason, or type…"
                      globalFilterFn={(row, queryText) =>
                        row.organizationName
                          .toLowerCase()
                          .includes(queryText) ||
                        row.reason.toLowerCase().includes(queryText) ||
                        creditLedgerKindLabels[row.kind]
                          .toLowerCase()
                          .includes(queryText)
                      }
                    />
                  )}
                </TabsContent>
              </Tabs>
            </>
          )}
        </div>
      </div>

      {adjusting && (
        <AdjustCreditsDialog
          key={adjusting.organizationId}
          workspace={adjusting}
          open={Boolean(adjusting)}
          onOpenChange={(open) => {
            if (!open) setAdjusting(null);
          }}
          readOnly={readOnly}
        />
      )}
    </div>
  );
}
