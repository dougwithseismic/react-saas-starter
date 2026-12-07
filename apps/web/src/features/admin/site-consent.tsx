/*
 * Admin → Site settings → Cookie banner (PRD 80, part D). Off, a notice, or
 * opt-in, which holds back analytics, A/B tests and custom code until the
 * visitor says yes. The preview is the banner itself, in the site's styles.
 */
import {
  consentLimits,
  defaultConsentText,
  type SiteConsent,
  type SiteConsentInput,
  siteConsentInputSchema,
  siteConsentSchema,
} from "@repo/contracts";
import {
  Button,
  CheckboxField,
  Field,
  Input,
  RadioCards,
  SettingsCard,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CircleAlert,
  Cookie,
  Info,
  Megaphone,
  ShieldCheck,
} from "lucide-react";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { ConsentCard, cookieSettingsHref } from "../site/consent/banner";
import { siteConsentOptions } from "./queries";

const modes = [
  {
    value: "off",
    label: "Off",
    description: "No banner. Analytics and custom code run for everyone.",
    icon: <Cookie />,
  },
  {
    value: "notice",
    label: "Notice",
    description:
      "Tells visitors you use cookies. Everything runs from the start.",
    icon: <Megaphone />,
  },
  {
    value: "opt-in",
    label: "Ask first",
    description:
      "Nothing is tracked and no custom code runs until the visitor accepts.",
    icon: <ShieldCheck />,
  },
] as const;

const pick = ({ mode, regional, text, policyUrl }: SiteConsent) => ({
  mode,
  regional,
  text,
  policyUrl,
});

function ConsentForm({ saved }: { saved: SiteConsent }) {
  const queryClient = useQueryClient();
  const textId = useId();
  const policyId = useId();
  const [draft, setDraft] = useState<SiteConsentInput>(() => pick(saved));
  // Off hides the other fields, so they're saved as they were.
  const input: SiteConsentInput =
    draft.mode === "off" ? { ...pick(saved), mode: "off" } : draft;
  const parsed = siteConsentInputSchema.safeParse(input);
  const changed = JSON.stringify(input) !== JSON.stringify(pick(saved));
  const set = (next: Partial<SiteConsentInput>) =>
    setDraft((current) => ({ ...current, ...next }));
  const save = useMutation({
    mutationFn: (input: SiteConsentInput) =>
      post("/api/admin/site/consent", siteConsentSchema, input, "PUT"),
    onSuccess: (next) => {
      queryClient.setQueryData(siteConsentOptions.queryKey, next);
      setDraft(pick(next));
      toast.success(
        next.mode === "off"
          ? "The cookie banner is off."
          : next.mode === "notice"
            ? "Visitors see a cookie notice."
            : "Visitors are asked before anything is tracked.",
      );
    },
    onError: (error) => toast.error(error.message),
  });
  const issue = (key: "text" | "policyUrl") =>
    parsed.success
      ? null
      : (parsed.error.issues.find((found) => found.path[0] === key)?.message ??
        null);
  // The banner's mode while it shows; null when it's off.
  const shown = draft.mode === "off" ? null : draft.mode;
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (parsed.success && changed) save.mutate(parsed.data);
      }}
    >
      <RadioCards
        aria-label="Cookie banner"
        columns={3}
        value={draft.mode}
        onValueChange={(value) =>
          set({ mode: value as SiteConsentInput["mode"] })
        }
        options={modes.map((mode) => ({ ...mode }))}
      />
      {shown && (
        <>
          <div data-find="consent.regional" className="grid gap-1.5">
            <CheckboxField
              label="Only where the law expects it"
              description="Visitors in the EU, the EEA, the UK and Switzerland see the banner; everyone else doesn't. A visitor whose country isn't known is asked."
              checked={draft.regional}
              onCheckedChange={(checked) => set({ regional: checked === true })}
            />
            {draft.regional && !saved.countryKnown && (
              <p className="flex items-start gap-2 pl-6 leading-[1.6]">
                <CircleAlert
                  aria-hidden
                  className="mt-0.5 size-3.5 shrink-0 text-(--fr-warning)"
                />
                <span>
                  No country header is set, so every visitor is asked. Name your
                  host's header under{" "}
                  <a href="#countries" className="text-tint hover:underline">
                    Countries
                  </a>
                  .
                </span>
              </p>
            )}
          </div>
          <Field
            find="consent.text"
            label="Banner text"
            htmlFor={textId}
            hint={`${draft.text.length}/${consentLimits.text}. Leave it empty for the default.`}
            error={issue("text")}
          >
            <Textarea
              id={textId}
              rows={2}
              value={draft.text}
              maxLength={consentLimits.text}
              placeholder={defaultConsentText[shown]}
              onChange={(event) => set({ text: event.target.value })}
            />
          </Field>
          <Field
            find="consent.policyUrl"
            label="Cookie policy"
            htmlFor={policyId}
            hint="A page on your site or an https:// address. Shown as a link in the banner."
            error={issue("policyUrl")}
          >
            <Input
              id={policyId}
              value={draft.policyUrl}
              placeholder="/privacy"
              spellCheck={false}
              autoCapitalize="none"
              className="max-w-96"
              onChange={(event) => set({ policyUrl: event.target.value })}
            />
          </Field>
          <div className="grid gap-1.5">
            <span className="font-[550] text-foreground">Preview</span>
            <div className="site rounded-[10px] bg-(--fr-input) p-4">
              <ConsentCard
                mode={shown}
                text={draft.text.trim()}
                policyUrl={draft.policyUrl.trim()}
              />
            </div>
          </div>
          <p className="flex items-start gap-2 text-(--fr-text-muted) leading-[1.6]">
            <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            <span>
              Add a "Cookie settings" link to <code>{cookieSettingsHref}</code>{" "}
              in your footer so visitors can change their answer.
              {draft.mode === "opt-in" &&
                " The app's own screens follow the same answer. Account events the server records itself (sign-ups, sign-ins) are kept either way."}
            </span>
          </p>
        </>
      )}
      <div>
        <Button
          type="submit"
          variant="secondary"
          disabled={!changed || !parsed.success}
          loading={save.isPending}
        >
          Save cookie banner
        </Button>
      </div>
    </form>
  );
}

export function CookieBannerCard() {
  const consent = useQuery(siteConsentOptions);
  return (
    <div id="cookies" className="scroll-mt-4">
      <SettingsCard
        find="consent"
        title="Cookie banner"
        description="Tell visitors about cookies, or ask before tracking them. With Ask first, analytics, A/B tests and your custom code wait for a yes, in the browser and on the server."
      >
        {consent.isPending ? (
          <Loading />
        ) : consent.isError ? (
          <QueryError error={consent.error} retry={() => consent.refetch()} />
        ) : (
          <ConsentForm saved={consent.data} />
        )}
      </SettingsCard>
    </div>
  );
}
