/*
 * A product's license keys (PRD 150, part A), on a download's or bundle's
 * page in Admin → Store → Products: whether each copy sold issues a key,
 * how many activations a key allows (blank for no limit), and whether it
 * lasts forever or a number of days from the order. It saves on its own,
 * apart from the product's Save: the switch at once, the numbers with
 * their own button. Keys already sold keep the terms they were sold with.
 */
import {
  type LicenseSetting,
  type LicenseSettingInput,
  licenseLimits,
  licenseSettingSchema,
} from "@repo/contracts";
import {
  Button,
  Field,
  Input,
  RadioCards,
  SettingsCard,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type KeyboardEvent, useId, useState } from "react";
import { post, problemOf } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import { productLicenseOptions } from "./queries";

type Draft = { limit: string; lasts: "forever" | "days"; days: string };

const draftOf = (setting: LicenseSetting): Draft => ({
  limit:
    setting.activationLimit === null ? "" : String(setting.activationLimit),
  lasts: setting.days === null ? "forever" : "days",
  days: setting.days === null ? "365" : String(setting.days),
});

/** A whole number typed in a box, or what's wrong with it. */
function wholeNumber(text: string, max: number, what: string) {
  const value = text.trim();
  if (!/^\d+$/.test(value)) return { problem: `Type ${what} as a number` };
  const number = Number(value);
  if (number < 1) return { problem: `Type ${what} of at least 1` };
  if (number > max) return { problem: `At most ${max.toLocaleString()}` };
  return { value: number };
}

function readDraft(draft: Draft) {
  const limit =
    draft.limit.trim() === ""
      ? { value: null }
      : wholeNumber(draft.limit, licenseLimits.activationLimit, "a limit");
  const days =
    draft.lasts === "forever"
      ? { value: null }
      : wholeNumber(draft.days, licenseLimits.days, "the days");
  return {
    limitProblem: "problem" in limit ? limit.problem : null,
    daysProblem: "problem" in days ? days.problem : null,
    activationLimit: "value" in limit ? (limit.value ?? null) : null,
    days: "value" in days ? (days.value ?? null) : null,
  };
}

export function LicenseSettingCard({
  productId,
  productTitle,
  readOnly,
}: {
  productId: string;
  productTitle: string;
  readOnly: boolean;
}) {
  const query = useQuery(productLicenseOptions(productId));
  const setting = query.data;
  if (!setting) return null;
  return (
    <SettingForm
      // A fresh form each time the saved setting changes.
      key={`${setting.enabled}-${setting.activationLimit}-${setting.days}`}
      setting={setting}
      productTitle={productTitle}
      readOnly={readOnly}
    />
  );
}

function SettingForm({
  setting,
  productTitle,
  readOnly,
}: {
  setting: LicenseSetting;
  productTitle: string;
  readOnly: boolean;
}) {
  const ids = { enabled: useId(), limit: useId(), days: useId() };
  const [draft, setDraft] = useState(() => draftOf(setting));
  const [attempted, setAttempted] = useState(false);
  const read = readDraft(draft);
  const dirty =
    setting.enabled &&
    (read.activationLimit !== setting.activationLimit ||
      read.days !== setting.days ||
      read.limitProblem !== null ||
      read.daysProblem !== null);
  const save = useMutation({
    mutationFn: (input: LicenseSettingInput) =>
      post(
        `/api/admin/store/products/${encodeURIComponent(setting.productId)}/license`,
        licenseSettingSchema,
        input,
        "PUT",
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(
        productLicenseOptions(setting.productId).queryKey,
        saved,
      );
      toast.success(
        saved.enabled
          ? "License keys saved. New sales get these terms."
          : "This product no longer issues license keys.",
      );
    },
    onError: (error) => toast.error(problemOf(error)),
  });
  const submit = () => {
    setAttempted(true);
    if (read.limitProblem || read.daysProblem) return;
    save.mutate({
      enabled: true,
      activationLimit: read.activationLimit,
      days: read.days,
    });
  };
  // Enter saves these numbers, not the product's form around them.
  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    submit();
  };
  const set = (patch: Partial<Draft>) =>
    setDraft((current) => ({ ...current, ...patch }));
  return (
    <SettingsCard
      title="License keys"
      description="Each copy sold makes a key your app checks with the license API. Keys go in the order email, on the order's page and in the buyer's account."
    >
      <div className="flex items-start justify-between gap-3">
        <label htmlFor={ids.enabled} className="grid gap-0.5">
          <span className="text-foreground">Issue a license key</span>
          <span className="text-muted-foreground">
            One key per copy, free orders included. A full refund revokes it.
          </span>
        </label>
        <Switch
          id={ids.enabled}
          checked={setting.enabled}
          disabled={readOnly || save.isPending}
          onCheckedChange={(on) =>
            save.mutate(
              on
                ? {
                    enabled: true,
                    activationLimit: read.limitProblem
                      ? setting.activationLimit
                      : read.activationLimit,
                    days: read.daysProblem ? setting.days : read.days,
                  }
                : {
                    enabled: false,
                    activationLimit: setting.activationLimit,
                    days: setting.days,
                  },
            )
          }
        />
      </div>
      {setting.enabled && (
        <>
          <Field
            label="Activation limit"
            htmlFor={ids.limit}
            hint="The devices or installs one key can be active on at once. Leave it blank for no limit."
            error={attempted ? read.limitProblem : null}
          >
            <Input
              id={ids.limit}
              inputMode="numeric"
              placeholder="Unlimited"
              className="max-w-40"
              value={draft.limit}
              disabled={readOnly}
              onKeyDown={onEnter}
              onChange={(event) => set({ limit: event.target.value })}
            />
          </Field>
          <RadioCards
            columns={2}
            aria-label="How long a key lasts"
            value={draft.lasts}
            disabled={readOnly}
            onValueChange={(value) =>
              set({ lasts: value === "days" ? "days" : "forever" })
            }
            options={[
              {
                value: "forever",
                label: "Lasts forever",
                description: "The key works for as long as the sale stands.",
              },
              {
                value: "days",
                label: "A number of days",
                description: "Counted from the order; then it answers expired.",
              },
            ]}
          />
          {draft.lasts === "days" && (
            <Field
              label="Days from the order"
              htmlFor={ids.days}
              error={attempted ? read.daysProblem : null}
            >
              <Input
                id={ids.days}
                inputMode="numeric"
                className="max-w-40"
                value={draft.days}
                disabled={readOnly}
                onKeyDown={onEnter}
                onChange={(event) => set({ days: event.target.value })}
              />
            </Field>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/admin/store/licenses"
              search={{ q: productTitle }}
              className="text-muted-foreground hover:underline"
            >
              {setting.issued === 1
                ? "1 key issued"
                : `${setting.issued.toLocaleString()} keys issued`}
            </Link>
            {dirty && !readOnly && (
              <Button
                type="button"
                size="sm"
                loading={save.isPending}
                onClick={submit}
              >
                Save license keys
              </Button>
            )}
          </div>
        </>
      )}
    </SettingsCard>
  );
}
