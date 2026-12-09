/*
 * Links for each variant (PRD 149 part B): on a running test's page in
 * Admin → Experiments, one short link and QR code per variant, each pinned
 * to its variant, made (or found) in one click. Print one on each flyer and
 * see which works: everyone a link sends sees its variant, they're left out
 * of the test's results, and their numbers are here.
 */
import {
  type Experiment,
  type VariantLinks as VariantLinksData,
  variantLinksSchema,
} from "@repo/contracts";
import { Alert, Button, SeriesSwatch, Spinner, toast } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { BarChart3, QrCode } from "lucide-react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { count, percent } from "../experiments/queries";
import { qrFile, refreshLinks, variantLinksOptions } from "./queries";
import { CopyLink, QrDownloads } from "./share";
import { shortText, useReadOnly } from "./shared";

type Row = VariantLinksData["variants"][number];

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      <dt className="truncate text-(--fr-text-muted)">{label}</dt>
      <dd className="font-[550] text-foreground tabular-nums">{value}</dd>
    </div>
  );
}

function VariantLinkCard({ row, index }: { row: Row; index: number }) {
  const { link } = row;
  return (
    <section
      aria-label={`${row.name}'s link`}
      data-variant-link={row.key}
      className="grid min-w-0 content-start gap-3 rounded-(--fr-radius-card) border border-border bg-(--fr-card) p-3 shadow-(--fr-card-shadow)"
    >
      <div className="flex min-w-0 items-center gap-2">
        <SeriesSwatch index={index} />
        <h3 className="truncate font-[550] text-foreground">{row.name}</h3>
      </div>
      {link ? (
        <>
          <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-3 max-sm:grid-cols-[5rem_minmax(0,1fr)]">
            <a
              href={qrFile(link.id, "qr.svg")}
              target="_blank"
              rel="noreferrer"
              className="block rounded-md border border-border bg-white p-1.5"
              aria-label={`Open ${row.name}'s QR code`}
            >
              <img
                src={qrFile(link.id, "qr.svg", { v: link.updatedAt })}
                alt={`QR code for ${shortText(link.url)}`}
                width={96}
                height={96}
                className="block size-full"
              />
            </a>
            <div className="grid min-w-0 gap-2.5">
              <span
                data-variant-link-url=""
                className="min-w-0 break-all rounded-md bg-(--fr-input) px-2 py-1.5 font-[550] font-mono text-[13px] text-foreground"
              >
                {shortText(link.url)}
              </span>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                <Stat label="Scans, 30 days" value={count(link.recent.scans)} />
                <Stat
                  label="Clicks, 30 days"
                  value={count(link.recent.clicks)}
                />
                <Stat label="Visitors" value={count(row.visitors)} />
                <Stat
                  label="Converted"
                  value={
                    row.visitors
                      ? `${count(row.conversions)} · ${percent(row.conversions / row.visitors)}`
                      : "—"
                  }
                />
              </dl>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <CopyLink url={link.url} />
            <QrDownloads linkId={link.id} />
            <Button asChild variant="ghost" size="sm">
              <Link
                to="/admin/links/$linkId/stats"
                params={{ linkId: link.id }}
              >
                <BarChart3 />
                Stats
              </Link>
            </Button>
          </div>
        </>
      ) : (
        <div className="grid h-24 place-content-center rounded-(--fr-radius) border border-border border-dashed px-3 text-center text-(--fr-text-muted)">
          No link for {row.name} yet.
        </div>
      )}
    </section>
  );
}

export function VariantLinks({ experiment }: { experiment: Experiment }) {
  const readOnly = useReadOnly();
  const options = variantLinksOptions(experiment.id);
  const query = useQuery(options);
  const make = useMutation({
    mutationFn: () =>
      post("/api/admin/links/variant-links", variantLinksSchema, {
        experimentId: experiment.id,
      }),
    onSuccess: (made) => {
      queryClient.setQueryData(options.queryKey, made);
      void refreshLinks();
    },
    onError: (error) => toast.error(error.message),
  });
  const data = query.data;
  const missing = data?.variants.filter((row) => !row.link).length ?? 0;
  const some = data ? missing < data.variants.length : false;
  return (
    <section aria-labelledby="variant-links" className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 id="variant-links" className="mr-auto font-[550] text-foreground">
          Links for each variant
        </h2>
        {data && !data.problem && !readOnly && missing > 0 && (
          <Button
            type="button"
            disabled={make.isPending}
            onClick={() => make.mutate()}
          >
            {make.isPending ? <Spinner /> : <QrCode />}
            {!some
              ? "Make links"
              : missing === 1
                ? "Make the missing link"
                : "Make the missing links"}
          </Button>
        )}
      </div>
      <p className="text-(--fr-text-muted) leading-[1.6]">
        A short link and QR code per variant, each opening its variant for
        everyone it sends: put one on each flyer or poster to see which works.
        The people they send are left out of the test's results and counted
        here.
      </p>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <QueryError error={query.error} retry={() => query.refetch()} />
      ) : (
        <>
          {experiment.status === "paused" && !query.data.problem && (
            <Alert tone="warning" title="The test is paused">
              Until it runs again, its links open the page as everyone sees it.
            </Alert>
          )}
          {query.data.problem && (
            <Alert tone="info" title="No links for this test">
              {query.data.problem}
            </Alert>
          )}
          <div className="grid grid-cols-2 gap-2.5 max-lg:grid-cols-1">
            {query.data.variants.map((row, index) => (
              <VariantLinkCard key={row.variantId} row={row} index={index} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
