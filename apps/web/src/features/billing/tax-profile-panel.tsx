import {
  billingTaxProfileSchema,
  type TaxIdType,
  taxIdTypeLabels,
  taxIdTypes,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Feedback,
  Field,
  Input,
  Panel,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, problemOf } from "../../lib/api";
import { billingPath, taxProfileOptions } from "./queries";

/**
 * Organisation B2B tax, VAT/GST ID and billing address settings (PRD 168, Part B).
 * Rendered on Organisation → Billing for owners and admins.
 */
export function TaxProfilePanel({
  organizationId,
  readOnly,
  provider,
  providerName,
}: {
  organizationId: string;
  readOnly: boolean;
  provider?: string;
  providerName?: string;
}) {
  const isMor =
    provider === "stripe_managed" ||
    provider === "paddle" ||
    provider === "lemonsqueezy" ||
    provider === "whop";
  const queryClient = useQueryClient();
  const profile = useQuery(taxProfileOptions(organizationId));
  const idPrefix = useId();

  const [legalName, setLegalName] = useState("");
  const [taxIdType, setTaxIdType] = useState<TaxIdType | "">("");
  const [taxId, setTaxId] = useState("");
  const [billingCountry, setBillingCountry] = useState("");
  const [billingAddress, setBillingAddress] = useState("");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!profile.data) return;
    setLegalName(profile.data.legalName ?? "");
    setTaxIdType(profile.data.taxIdType ?? "");
    setTaxId(profile.data.taxId ?? "");
    setBillingCountry(profile.data.billingCountry ?? "");
    setBillingAddress(profile.data.billingAddress ?? "");
  }, [profile.data]);

  const save = useMutation({
    mutationFn: () =>
      post(
        `${billingPath(organizationId)}/tax-profile`,
        billingTaxProfileSchema,
        {
          legalName: legalName.trim() || null,
          taxId: taxId.trim() || null,
          taxIdType: taxIdType || null,
          billingCountry: billingCountry.trim().toUpperCase() || null,
          billingAddress: billingAddress.trim() || null,
        },
        "PUT",
      ),
    onSuccess: (updated) => {
      queryClient.setQueryData(
        taxProfileOptions(organizationId).queryKey,
        updated,
      );
      setSavedNotice("Tax and VAT details saved.");
      toast.success("Tax and VAT details saved");
    },
    onError: (error) => {
      setSavedNotice(null);
      toast.error(problemOf(error));
    },
  });

  if (profile.isPending) {
    return (
      <Panel title="Tax & VAT details">
        <Loading />
      </Panel>
    );
  }
  if (profile.error) {
    return (
      <Panel title="Tax & VAT details">
        <QueryError
          error={profile.error}
          retry={() => void profile.refetch()}
        />
      </Panel>
    );
  }

  const data = profile.data;

  return (
    <Panel title="Tax & VAT details">
      <div className="grid gap-4">
        {data && (
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            {isMor ? (
              <Badge variant="success">
                Global tax: Handled by {providerName ?? "Merchant of Record"}{" "}
                (MoR)
              </Badge>
            ) : (
              <>
                <Badge
                  variant={data.automaticTaxEnabled ? "success" : "neutral"}
                >
                  Stripe automatic tax:{" "}
                  {data.automaticTaxEnabled ? "Active" : "Off"}
                </Badge>
                <Badge
                  variant={data.taxIdCollectionEnabled ? "success" : "neutral"}
                >
                  Checkout VAT/GST ID collection:{" "}
                  {data.taxIdCollectionEnabled ? "Active" : "Off"}
                </Badge>
              </>
            )}
          </div>
        )}
        <p className="helper">
          Save your company's legal name, VAT or GST number and billing address
          for B2B invoices.
        </p>
        <Feedback
          error={save.error ? problemOf(save.error) : null}
          notice={savedNotice}
        />
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            setSavedNotice(null);
            save.mutate();
          }}
        >
          <Field
            label="Legal company name"
            htmlFor={`${idPrefix}-legal-name`}
            optional
          >
            <Input
              id={`${idPrefix}-legal-name`}
              value={legalName}
              onChange={(event) => setLegalName(event.target.value)}
              placeholder="Acme Holdings Ltd"
              maxLength={200}
              disabled={readOnly || save.isPending}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Tax ID type"
              htmlFor={`${idPrefix}-tax-id-type`}
              optional
            >
              <select
                id={`${idPrefix}-tax-id-type`}
                value={taxIdType}
                onChange={(event) =>
                  setTaxIdType(event.target.value as TaxIdType | "")
                }
                disabled={readOnly || save.isPending}
                className="h-7.5 w-full min-w-0 rounded-md border border-transparent bg-input px-[7px] text-(--fr-input-text) outline-none transition-[border-color,box-shadow,background-color] duration-(--duration-fast) focus:border-(--fr-input-border-active) disabled:text-(--fr-input-text-disabled)"
              >
                <option value="">Select type…</option>
                {taxIdTypes.map((type) => (
                  <option key={type} value={type}>
                    {taxIdTypeLabels[type]}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="VAT / GST / Tax ID"
              htmlFor={`${idPrefix}-tax-id`}
              optional
            >
              <Input
                id={`${idPrefix}-tax-id`}
                value={taxId}
                onChange={(event) => setTaxId(event.target.value)}
                placeholder="GB123456789"
                maxLength={64}
                disabled={readOnly || save.isPending}
              />
            </Field>
          </div>
          <Field
            label="Billing country"
            htmlFor={`${idPrefix}-billing-country`}
            hint="Two-letter ISO country code (for example GB, DE or US)."
            optional
          >
            <Input
              id={`${idPrefix}-billing-country`}
              value={billingCountry}
              onChange={(event) =>
                setBillingCountry(event.target.value.toUpperCase())
              }
              placeholder="GB"
              maxLength={2}
              disabled={readOnly || save.isPending}
            />
          </Field>
          <Field
            label="Billing address"
            htmlFor={`${idPrefix}-billing-address`}
            optional
          >
            <Textarea
              id={`${idPrefix}-billing-address`}
              value={billingAddress}
              onChange={(event) => setBillingAddress(event.target.value)}
              placeholder="100 High Street, London, EC1A 1BB"
              maxLength={500}
              disabled={readOnly || save.isPending}
            />
          </Field>
          <div className="actions">
            <Button type="submit" disabled={readOnly} loading={save.isPending}>
              Save tax details
            </Button>
          </div>
        </form>
      </div>
    </Panel>
  );
}
