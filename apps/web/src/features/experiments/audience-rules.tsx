/*
 * Personalisation (PRD 49): keep showing a finished test's variant to the
 * audience it won, and see and stop those rules on the page.
 */
import {
  type CountryCode,
  controlKey,
  countryFlag,
  countryName,
  type Experiment,
  type ExperimentSegment,
  isPageRuleAudience,
  type PageRule,
  pageRuleAudienceName,
  pageRuleListSchema,
  type VariantResult,
} from "@repo/contracts";
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Globe, Target, X } from "lucide-react";
import { useId, useState } from "react";
import { CountryPicker } from "../../components/country-picker";
import { post, remove } from "../../lib/api";
import {
  adminKey,
  pageRulesOptions,
  siteCountryOptions,
} from "../admin/queries";

const audience = (rule: Pick<PageRule, "segment" | "value">) =>
  pageRuleAudienceName(rule.segment, rule.value);

function useRuleChanges() {
  const queryClient = useQueryClient();
  const refresh = () =>
    void queryClient.invalidateQueries({
      queryKey: [...adminKey, "page-rules"],
    });
  const create = useMutation({
    mutationFn: (input: {
      experimentId: string;
      variantId: string;
      segment: ExperimentSegment;
      value: string;
    }) => post("/api/admin/page-rules", pageRuleListSchema, input),
    onSuccess: (_, input) => {
      refresh();
      toast.success(
        `Showing it to ${pageRuleAudienceName(input.segment, input.value)}`,
      );
    },
    onError: (error) => toast.error(error.message),
  });
  const stop = useMutation({
    mutationFn: (rule: PageRule) =>
      remove(`/api/admin/page-rules/${encodeURIComponent(rule.id)}`),
    onSuccess: (_, rule) => {
      refresh();
      toast.success(`${audience(rule)} see the page as published again`);
    },
    onError: (error) => toast.error(error.message),
  });
  return { create, stop };
}

/**
 * Under a group of a finished page test whose leader isn't the control:
 * show the leader to that audience, or say it already is.
 */
export function ShowToAudience({
  experiment,
  segment,
  value,
  leader,
}: {
  experiment: Experiment;
  segment: ExperimentSegment;
  value: string;
  leader: VariantResult | null;
}) {
  const eligible =
    experiment.kind === "page" &&
    experiment.status === "completed" &&
    isPageRuleAudience(segment, value);
  const rules = useQuery({
    ...pageRulesOptions(experiment.pageId),
    enabled: eligible,
  });
  const { create, stop } = useRuleChanges();
  if (!eligible || !rules.data) return null;
  const current = rules.data.rules.find(
    (rule) => rule.segment === segment && rule.value === value,
  );
  const name = pageRuleAudienceName(segment, value);
  const mine =
    current?.experimentId === experiment.id && current.label === leader?.name;
  if (mine && current)
    return (
      <div className="flex items-center gap-2 rounded-(--fr-radius) bg-(--fr-input) px-2.5 py-1.5">
        <Target aria-hidden className="size-3.5 shrink-0 text-tint" />
        <span className="mr-auto">
          {current.label} is shown to {name}
        </span>
        <Button
          size="sm"
          variant="ghost"
          loading={stop.isPending}
          onClick={() => stop.mutate(current)}
        >
          Stop
        </Button>
      </div>
    );
  if (!leader || leader.key === controlKey) return null;
  return (
    <div className="grid gap-1">
      <Button
        size="sm"
        variant="secondary"
        className="justify-self-start"
        loading={create.isPending}
        onClick={() =>
          create.mutate({
            experimentId: experiment.id,
            variantId: leader.variantId,
            segment,
            value,
          })
        }
      >
        <Target /> Show {leader.name} to {name}
      </Button>
      {current && (
        <span className="text-(--fr-text-muted)">
          Replaces {current.label}
          {current.experimentName ? ` from ${current.experimentName}` : ""},
          shown to {name} now.
        </span>
      )}
    </div>
  );
}

/** On a page: who sees something other than the published content. */
export function PageAudiences({ pageId }: { pageId: string }) {
  const rules = useQuery(pageRulesOptions(pageId));
  const { stop } = useRuleChanges();
  if (!rules.data?.rules.length) return null;
  return (
    <ul aria-label="Shown to audiences" className="grid gap-2 pl-2.5">
      {rules.data.rules.map((rule) => (
        <li
          key={rule.id}
          aria-label={`${rule.label} for ${audience(rule)}`}
          className="flex items-start gap-2"
        >
          <Target aria-hidden className="mt-0.5 size-3.5 shrink-0 text-tint" />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="text-foreground">
              {audience(rule).replace(/^./, (c) => c.toUpperCase())} see{" "}
              {rule.label}
            </span>
            {rule.experimentId && (
              <Link
                to="/admin/experiments/$experimentId"
                params={{ experimentId: rule.experimentId }}
                search={{}}
                className="truncate text-(--fr-text-muted) no-underline hover:underline"
              >
                From {rule.experimentName ?? "a test"}
              </Link>
            )}
          </span>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Stop showing ${rule.label} to ${audience(rule)}`}
            loading={stop.isPending && stop.variables?.id === rule.id}
            onClick={() => stop.mutate(rule)}
          >
            <X />
          </Button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Under a finished page test's results by country (PRD 61): pick a variant
 * and any country, searchable, and that country's visitors get the variant
 * from now on, without a test. Countries too small for the table to call
 * still count: a market you know is different needn't wait for traffic.
 */
export function ShowToCountry({ experiment }: { experiment: Experiment }) {
  const eligible =
    experiment.kind === "page" && experiment.status === "completed";
  const rules = useQuery({
    ...pageRulesOptions(experiment.pageId),
    enabled: eligible,
  });
  const country = useQuery({ ...siteCountryOptions, enabled: eligible });
  const { create, stop } = useRuleChanges();
  const ids = { title: useId(), variant: useId(), country: useId() };
  const variants = experiment.variants.filter(
    (variant) => variant.key !== controlKey && variant.content,
  );
  const [variantId, setVariantId] = useState("");
  const [code, setCode] = useState<CountryCode | "">("");
  if (!eligible || !rules.data || variants.length === 0) return null;
  const chosen =
    variants.find((variant) => variant.id === variantId) ??
    (variants.length === 1 ? variants[0] : undefined);
  const countryRules = rules.data.rules.filter(
    (rule) => rule.segment === "country",
  );
  const current = countryRules.find((rule) => rule.value === code);
  const header = country.data?.header ?? "";
  return (
    <section
      aria-labelledby={ids.title}
      className="grid gap-3 rounded-(--fr-radius-card) border border-border bg-(--fr-card) p-3 shadow-(--fr-card-shadow)"
    >
      <div className="grid gap-0.5">
        <h3 id={ids.title} className="font-[550] text-foreground">
          Show a variant to a country
        </h3>
        <p className="text-(--fr-text-muted) leading-[1.6]">
          Visitors from that country get the variant from now on, without a
          test. Everyone else gets the page as published.
        </p>
      </div>
      {country.data && !header && (
        <p className="flex items-start gap-2 rounded-(--fr-radius) bg-(--fr-warning-dimmed) px-2.5 py-2 leading-[1.6]">
          <Globe
            aria-hidden
            className="mt-0.5 size-3.5 shrink-0 text-(--fr-warning)"
          />
          <span>
            No visitor matches until your host's country header is named in{" "}
            <Link
              to="/admin/site"
              hash="countries"
              className="text-tint hover:underline"
            >
              Site settings
            </Link>
            .
          </span>
        </p>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2 max-md:grid-cols-1">
        <div className="grid gap-1">
          {variants.length === 1 ? (
            <span className="text-(--fr-text-muted)">Variant</span>
          ) : (
            <label htmlFor={ids.variant} className="text-(--fr-text-muted)">
              Variant
            </label>
          )}
          {variants.length === 1 ? (
            // One variant to show: name it rather than offer a choice of one.
            <span className="flex h-7.5 items-center truncate rounded-md bg-input px-[7px]">
              {variants[0]?.name}
            </span>
          ) : (
            <Select value={chosen?.id ?? ""} onValueChange={setVariantId}>
              <SelectTrigger id={ids.variant}>
                <SelectValue placeholder="Choose a variant…" />
              </SelectTrigger>
              <SelectContent>
                {variants.map((variant) => (
                  <SelectItem key={variant.id} value={variant.id}>
                    {variant.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <div className="grid gap-1">
          <label htmlFor={ids.country} className="text-(--fr-text-muted)">
            Country
          </label>
          <CountryPicker id={ids.country} value={code} onChange={setCode} />
        </div>
        <Button
          variant="secondary"
          disabled={!chosen || !code}
          loading={create.isPending}
          onClick={() =>
            chosen &&
            code &&
            create.mutate(
              {
                experimentId: experiment.id,
                variantId: chosen.id,
                segment: "country",
                value: code,
              },
              { onSuccess: () => setCode("") },
            )
          }
        >
          <Target /> Show to {code ? countryName(code) : "a country"}
        </Button>
      </div>
      {current && (
        <span className="text-(--fr-text-muted)">
          Replaces {current.label}
          {current.experimentName ? ` from ${current.experimentName}` : ""},
          shown to {audience(current)} now.
        </span>
      )}
      {countryRules.length > 0 && (
        <ul
          aria-label="Shown to countries"
          className="m-0 grid list-none rounded-(--fr-radius) border border-border p-0"
        >
          {countryRules.map((rule) => (
            <li
              key={rule.id}
              className="flex items-center gap-2 border-border border-b py-1 pr-1 pl-2.5 last:border-b-0"
            >
              <span aria-hidden>{countryFlag(rule.value)}</span>
              <span className="min-w-0 flex-1 truncate">
                {countryName(rule.value)} sees {rule.label}
                {rule.experimentId !== experiment.id && rule.experimentName && (
                  <span className="text-(--fr-text-muted)">
                    {" "}
                    · from {rule.experimentName}
                  </span>
                )}
              </span>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Stop showing ${rule.label} to ${audience(rule)}`}
                loading={stop.isPending && stop.variables?.id === rule.id}
                onClick={() => stop.mutate(rule)}
              >
                Stop
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
