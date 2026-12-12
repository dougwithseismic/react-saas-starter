import {
  type CreditLedgerEntry,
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
  Feedback,
  Panel,
  Progress,
  toast,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Coins, Sparkles } from "lucide-react";
import { useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { problemOf } from "../../lib/api";
import { relativeTime } from "../account/shared";
import {
  creditsLedgerOptions,
  creditsOptions,
  useTopUpCredits,
} from "./queries";

const columnHelper = createDataTableColumnHelper<CreditLedgerEntry>();

function kindBadgeVariant(
  kind: CreditLedgerKind,
): "success" | "tint" | "neutral" | "warning" | "destructive" {
  switch (kind) {
    case "topup":
      return "success";
    case "grant":
      return "tint";
    case "refund":
      return "success";
    case "debit":
      return "neutral";
    case "adjustment":
      return "warning";
    case "expire":
      return "destructive";
  }
}

/**
 * Organisation → Billing Credits & Top-Ups panel (PRD 169).
 * Passed via the `creditsPanel` slot into `BillingDetails` so `BillingDetails`
 * remains purely presentational.
 */
export function CreditsBillingCard({
  organizationId,
  readOnly,
}: {
  organizationId: string;
  readOnly: boolean;
}) {
  const summaryQuery = useQuery(creditsOptions(organizationId));
  const ledgerQuery = useQuery(
    creditsLedgerOptions(organizationId, { limit: 100, offset: 0 }),
  );
  const topUp = useTopUpCredits(organizationId);

  const columns = useMemo(
    () => [
      columnHelper.accessor("createdAt", {
        header: "When",
        cell: (info) => (
          <span className="whitespace-nowrap text-[11px] text-muted-foreground">
            {relativeTime(info.getValue())}
          </span>
        ),
      }),
      columnHelper.accessor("kind", {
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
      columnHelper.accessor("reason", {
        header: "Reason",
        cell: (info) => (
          <span className="text-foreground">{info.getValue()}</span>
        ),
      }),
      columnHelper.accessor("delta", {
        header: "Change",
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
      columnHelper.accessor("balanceAfter", {
        header: "Balance",
        cell: (info) => (
          <span className="whitespace-nowrap text-muted-foreground tabular-nums">
            {info.getValue().toLocaleString("en-GB")}
          </span>
        ),
      }),
    ],
    [],
  );

  if (summaryQuery.isPending) {
    return (
      <section className="wide">
        <Panel title="Credits & Top-Ups">
          <Loading />
        </Panel>
      </section>
    );
  }
  if (summaryQuery.error) {
    return (
      <section className="wide">
        <Panel title="Credits & Top-Ups">
          <QueryError
            error={summaryQuery.error}
            retry={() => void summaryQuery.refetch()}
          />
        </Panel>
      </section>
    );
  }

  const data = summaryQuery.data;
  if (!data) return null;

  const ledgerItems = ledgerQuery.data?.items ?? data.recentLedger;
  const allowanceShare =
    data.monthlyAllowance > 0
      ? Math.min(100, Math.round((data.balance / data.monthlyAllowance) * 100))
      : 0;

  return (
    <section className="wide" data-testid="credits-panel">
      <Panel title="Credits & Top-Ups">
        <div className="grid gap-5">
          <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-(--fr-card-border) bg-card/50 p-4">
            <div className="grid gap-1">
              <div className="flex items-center gap-2">
                <Coins className="size-4 text-muted-foreground" />
                <span className="font-medium text-[12px] text-muted-foreground">
                  Available balance
                </span>
                {data.lowBalance && (
                  <Badge variant="warning">Low balance</Badge>
                )}
              </div>
              <p className="font-semibold text-2xl text-foreground tabular-nums">
                {formatCredits(data.balance)}
              </p>
              <p className="helper">
                {plans[data.plan].name} includes{" "}
                {formatCredits(data.monthlyAllowance)} / month
                {data.rollover
                  ? " (unused credits roll over)."
                  : " (refreshes each billing cycle)."}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4 text-right text-[12px]">
              <div>
                <p className="text-muted-foreground">Lifetime granted</p>
                <p className="font-medium text-foreground tabular-nums">
                  {data.lifetimeGranted.toLocaleString("en-GB")}
                </p>
              </div>
              <div>
                <p className="text-muted-foreground">Lifetime spent</p>
                <p className="font-medium text-foreground tabular-nums">
                  {data.lifetimeSpent.toLocaleString("en-GB")}
                </p>
              </div>
            </div>
          </div>

          {data.monthlyAllowance > 0 && (
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between text-[12px] text-muted-foreground">
                <span>Balance vs monthly plan allowance</span>
                <span className="tabular-nums">
                  {data.balance.toLocaleString("en-GB")} /{" "}
                  {data.monthlyAllowance.toLocaleString("en-GB")}
                </span>
              </div>
              <Progress
                value={allowanceShare}
                label={`Credit balance: ${formatCredits(data.balance)}`}
                tone={data.lowBalance ? "warning" : "tint"}
              />
            </div>
          )}

          <div className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium text-[13px] text-foreground">
                Prepaid top-up packs
              </h3>
              {!data.topUpConfigured && (
                <span className="text-[12px] text-muted-foreground">
                  Payment checkout is not configured on this server.
                </span>
              )}
              {data.topUpConfigured && !data.canTopUp && (
                <span className="text-[12px] text-muted-foreground">
                  Only owners and admins can purchase top-up packs.
                </span>
              )}
            </div>

            <Feedback error={topUp.error ? problemOf(topUp.error) : null} />

            <div className="grid gap-3 sm:grid-cols-3">
              {data.packs.map((pack) => (
                <div
                  key={pack.id}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-(--fr-card-border) p-3.5"
                >
                  <div className="grid gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[13px] text-foreground">
                        {pack.name}
                      </span>
                      {pack.popular && (
                        <Badge variant="tint">
                          <Sparkles className="mr-1 size-3" />
                          Popular
                        </Badge>
                      )}
                    </div>
                    <p className="font-semibold text-lg text-foreground tabular-nums">
                      {pack.priceLabel}
                    </p>
                    <p className="text-[12px] text-muted-foreground">
                      {pack.description}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant={pack.popular ? "primary" : "secondary"}
                    disabled={
                      readOnly ||
                      !data.canTopUp ||
                      !data.topUpConfigured ||
                      topUp.isPending
                    }
                    loading={topUp.isPending && topUp.variables === pack.id}
                    onClick={() => {
                      topUp.mutate(pack.id, {
                        onError: (error) => toast.error(problemOf(error)),
                      });
                    }}
                  >
                    Buy {pack.name}
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <div className="grid gap-2">
            <h3 className="font-medium text-[13px] text-foreground">
              Recent credit ledger
            </h3>
            {ledgerItems.length === 0 ? (
              <p className="helper">No credit activity recorded yet.</p>
            ) : (
              <DataTable
                data={ledgerItems}
                columns={columns}
                getRowId={(row) => row.id}
                pageSize={10}
                ariaLabel="Credit ledger"
                searchPlaceholder="Filter ledger by reason or type…"
                globalFilterFn={(row, queryText) =>
                  row.reason.toLowerCase().includes(queryText) ||
                  row.kind.toLowerCase().includes(queryText) ||
                  creditLedgerKindLabels[row.kind]
                    .toLowerCase()
                    .includes(queryText)
                }
              />
            )}
          </div>
        </div>
      </Panel>
    </section>
  );
}
