/*
 * Admin → Site settings → Countries (PRD 61): the request header the site's
 * proxy puts the visitor's country in. The server reads it on assignment and
 * on audience rules; nothing in the browser sees a visitor's country. The
 * card checks the admin's own request, so it says whether the header arrives
 * before any visitor is counted.
 */
import {
  countryFlag,
  countryHeaderHosts,
  countryName,
  type SiteCountry,
  siteCountryInputSchema,
  siteCountrySchema,
} from "@repo/contracts";
import { Button, Field, Input, SettingsCard, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, Info } from "lucide-react";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { siteConsentOptions, siteCountryOptions } from "./queries";

function Status({ saved }: { saved: SiteCountry }) {
  const { header, yours } = saved;
  if (header && yours.country)
    return (
      <p className="flex items-start gap-2 leading-[1.6]">
        <CircleCheck
          aria-hidden
          className="mt-0.5 size-3.5 shrink-0 text-(--fr-success)"
        />
        <span>
          Working: your own request says{" "}
          <span aria-hidden>{countryFlag(yours.country)} </span>
          {countryName(yours.country)}.
        </span>
      </p>
    );
  if (header)
    return (
      <p className="flex items-start gap-2 leading-[1.6]">
        <CircleAlert
          aria-hidden
          className="mt-0.5 size-3.5 shrink-0 text-(--fr-warning)"
        />
        <span>
          Your own request doesn't carry <code>{header}</code>, so it would
          count as Not recorded. That's expected locally; on your live site,
          check your host adds it.
        </span>
      </p>
    );
  return null;
}

function CountryForm({ saved }: { saved: SiteCountry }) {
  const queryClient = useQueryClient();
  const id = useId();
  const [draft, setDraft] = useState(saved.header);
  const parsed = siteCountryInputSchema.safeParse({ header: draft });
  const changed = parsed.success && parsed.data.header !== saved.header;
  const save = useMutation({
    mutationFn: (header: string) =>
      post("/api/admin/site/country", siteCountrySchema, { header }, "PUT"),
    onSuccess: (next) => {
      queryClient.setQueryData(siteCountryOptions.queryKey, next);
      // The cookie banner's warning depends on the header (PRD 80, part D).
      void queryClient.invalidateQueries({
        queryKey: siteConsentOptions.queryKey,
      });
      setDraft(next.header);
      toast.success(
        next.header
          ? `New visitors are counted by country from ${next.header}.`
          : "Country targeting is off. Visitors' countries aren't recorded.",
      );
    },
    onError: (error) => toast.error(error.message),
  });
  // A known host's header on the admin's own request, not yet saved.
  const offered = saved.yours.present.find((name) => name !== saved.header);
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (parsed.success && changed) save.mutate(parsed.data.header);
      }}
    >
      <Field
        find="countries.header"
        label="Country header"
        htmlFor={id}
        hint="The header your host adds with the visitor's two-letter country code. Leave it empty to turn this off."
        error={
          parsed.success ? null : (parsed.error.issues[0]?.message ?? null)
        }
      >
        <Input
          id={id}
          value={draft}
          placeholder="cf-ipcountry"
          spellCheck={false}
          autoCapitalize="none"
          autoComplete="off"
          className="max-w-72 font-mono"
          onChange={(event) => setDraft(event.target.value)}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-(--fr-text-muted)">Your host:</span>
        {countryHeaderHosts.map((host) => (
          <Button
            key={host.header}
            type="button"
            size="sm"
            variant="ghost"
            aria-pressed={draft.trim().toLowerCase() === host.header}
            className="aria-pressed:bg-(--fr-input)"
            onClick={() => setDraft(host.header)}
          >
            {host.host}
          </Button>
        ))}
      </div>
      <p className="flex items-start gap-2 text-(--fr-text-muted) leading-[1.6]">
        <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>
          On Railway? Its edge doesn't add a country header. Proxy your domain
          through Cloudflare (the orange cloud) and use cf-ipcountry. Only name
          a header your proxy sets on every request, and keep the host's own
          address (such as your-app.up.railway.app) private, or visitors who
          reach it directly can choose their own country.
        </span>
      </p>
      <Status saved={saved} />
      {offered && (
        <p className="leading-[1.6]">
          Your request carries <code>{offered}</code>.{" "}
          <button
            type="button"
            className="text-tint hover:underline"
            onClick={() => setDraft(offered)}
          >
            Use it
          </button>
        </p>
      )}
      <div>
        <Button
          type="submit"
          variant="secondary"
          disabled={!changed}
          loading={save.isPending}
        >
          Save country header
        </Button>
      </div>
    </form>
  );
}

export function CountryCard() {
  const country = useQuery(siteCountryOptions);
  return (
    <div id="countries" className="scroll-mt-4">
      <SettingsCard
        find="countries"
        title="Countries"
        description="Record each visitor's country from a header your host adds. Results break down by country, a finished test's variant can be shown to a country, and bandits can learn per country. There's no IP lookup: without the header, nothing changes."
      >
        {country.isPending ? (
          <Loading />
        ) : country.isError ? (
          <QueryError error={country.error} retry={() => country.refetch()} />
        ) : (
          <CountryForm
            key={country.data.updatedAt ?? "off"}
            saved={country.data}
          />
        )}
      </SettingsCard>
    </div>
  );
}
