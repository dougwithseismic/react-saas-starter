/*
 * An organisation's single sign-on (PRD 64), for its owners: the identity
 * provider, the domain it signs in, the DNS record that proves the domain,
 * and the switch that makes it the only way in for that domain.
 */
import {
  type SsoProviderInput,
  type SsoSettings,
  ssoSettingsSchema,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  ConfirmAction,
  Feedback,
  Field,
  Input,
  Panel,
  PasswordInput,
  Switch,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { authClient, unwrap } from "../../lib/auth-client";
import { CopyButton } from "../affiliates/links";
import { ssoKey, ssoOptions, ssoPath } from "./queries";

export default function SsoPage() {
  const { organisationId = "" } = useParams({ strict: false });
  const client = useQueryClient();
  const settings = useQuery(ssoOptions(organisationId));
  const orgs = useQuery({
    queryKey: ["organisations"],
    queryFn: async ({ signal }) =>
      unwrap(await authClient.organization.list({ fetchOptions: { signal } })),
  });
  const name = orgs.data?.find((org) => org.id === organisationId)?.name;
  const [notice, setNotice] = useState("");
  const change = useMutation({
    mutationFn: async (input: {
      operation: () => Promise<SsoSettings>;
      notice: string;
    }) => ({ result: await input.operation(), notice: input.notice }),
    onMutate: () => setNotice(""),
    onSuccess: ({ result, notice }) => {
      client.setQueryData(ssoKey(organisationId), result);
      setNotice(notice);
    },
    // A refused check can still have changed something (a new TXT record
    // once the last one expired), so the settings are read again.
    onError: () =>
      void client.invalidateQueries({ queryKey: ssoKey(organisationId) }),
  });
  const path = ssoPath(organisationId);
  const data = settings.data;
  return (
    <main id="main-content" className="page">
      <div className="page-title">
        <h1>Single sign-on</h1>
        <p>
          Let people at {name ?? "your organisation"} sign in through your
          identity provider: Okta, Google Workspace, Microsoft Entra or any
          other OpenID Connect provider.
        </p>
        <Link to="/organisations" search={{ organisationId }}>
          Back to the organisation
        </Link>
      </div>
      <Feedback error={change.error?.message} notice={notice} />
      {settings.isPending ? (
        <Loading />
      ) : settings.error ? (
        <QueryError
          error={settings.error}
          retry={() => void settings.refetch()}
        />
      ) : (
        data && (
          <>
            <Panel title="1. Create an app in your identity provider">
              <p className="text-[13px] text-muted-foreground leading-[1.55]">
                Make an OpenID Connect web app (in Okta, an app integration; in
                Entra, an app registration; for Google Workspace, an internal
                OAuth client in Google Cloud), and give it this sign-in redirect
                URI.
              </p>
              <Copyable label="Redirect URI" value={data.callbackUrl} />
            </Panel>
            <ProviderForm
              key={data.provider?.createdAt ?? "new"}
              settings={data}
              busy={change.isPending}
              onSave={(input) =>
                change.mutate({
                  operation: () => post(path, ssoSettingsSchema, input, "PUT"),
                  notice: data.provider
                    ? "Saved."
                    : "Saved. Next, prove your organisation owns the domain.",
                })
              }
            />
            {data.provider && (
              <>
                <DomainPanel
                  settings={data}
                  busy={change.isPending}
                  onCheck={() =>
                    change.mutate({
                      operation: () =>
                        post(`${path}/verify-domain`, ssoSettingsSchema),
                      notice: `${data.provider?.domain} is verified. People with that email domain can now sign in with SSO.`,
                    })
                  }
                />
                <RequirePanel
                  settings={data}
                  busy={change.isPending}
                  onChange={(required) =>
                    change.mutate({
                      operation: () =>
                        post(
                          `${path}/require`,
                          ssoSettingsSchema,
                          { required },
                          "PUT",
                        ),
                      notice: required
                        ? "Single sign-on is now required for your domain."
                        : "Passwords and email links work again for your domain.",
                    })
                  }
                />
                <Panel title="Remove single sign-on">
                  <p className="text-[13px] text-muted-foreground leading-[1.55]">
                    People go back to signing in with a password, an email link
                    or a passkey. Accounts and memberships stay as they are.
                  </p>
                  <div className="actions">
                    <ConfirmAction
                      title="Remove single sign-on?"
                      description="Nobody will be able to sign in through your identity provider until you set it up again. Their accounts stay."
                      confirmLabel="Remove"
                      disabled={change.isPending}
                      onConfirm={() =>
                        change.mutate({
                          operation: () => remove(path, ssoSettingsSchema),
                          notice: "Single sign-on removed.",
                        })
                      }
                    >
                      Remove single sign-on
                    </ConfirmAction>
                  </div>
                </Panel>
              </>
            )}
          </>
        )
      )}
    </main>
  );
}

/** A value to paste somewhere else, with a copy button. */
function Copyable({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1.5">
      <span className="font-[550] text-[13px] text-foreground">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 select-all break-all rounded-md border border-(--fr-card-border) bg-(--fr-input) px-2.5 py-2 font-mono text-[12px] text-foreground">
          {value}
        </code>
        <CopyButton text={value} label="Copy" />
      </div>
    </div>
  );
}

function ProviderForm({
  settings,
  busy,
  onSave,
}: {
  settings: SsoSettings;
  busy: boolean;
  onSave: (input: SsoProviderInput) => void;
}) {
  const ids = {
    issuer: useId(),
    clientId: useId(),
    secret: useId(),
    domain: useId(),
    discovery: useId(),
  };
  const provider = settings.provider;
  const [advanced, setAdvanced] = useState(!!provider?.discoveryUrl);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? "").trim();
    onSave({
      issuer: text("issuer"),
      clientId: text("clientId"),
      domain: text("domain"),
      ...(text("clientSecret") ? { clientSecret: text("clientSecret") } : {}),
      ...(advanced && text("discoveryUrl")
        ? { discoveryUrl: text("discoveryUrl") }
        : {}),
    });
  }
  return (
    <Panel title="2. Connect it here">
      <form className="grid gap-4" onSubmit={submit}>
        <Field
          label="Issuer URL"
          htmlFor={ids.issuer}
          hint="Okta: https://your-company.okta.com. Google: https://accounts.google.com. Entra: https://login.microsoftonline.com/<tenant ID>/v2.0."
        >
          <Input
            id={ids.issuer}
            name="issuer"
            type="url"
            defaultValue={provider?.issuer}
            placeholder="https://your-company.okta.com"
            required
          />
        </Field>
        <Field label="Client ID" htmlFor={ids.clientId}>
          <Input
            id={ids.clientId}
            name="clientId"
            defaultValue={provider?.clientId}
            autoComplete="off"
            required
          />
        </Field>
        <Field
          label="Client secret"
          htmlFor={ids.secret}
          hint={
            provider?.clientSecretSet
              ? "Saved, and never shown again. Leave this empty to keep it."
              : "Stays on our server. Nobody can read it back, you included."
          }
        >
          <PasswordInput
            id={ids.secret}
            name="clientSecret"
            autoComplete="new-password"
            placeholder={provider?.clientSecretSet ? "••••••••  (saved)" : ""}
            required={!provider?.clientSecretSet}
          />
        </Field>
        <Field
          label="Email domain"
          htmlFor={ids.domain}
          hint="People whose email ends in this domain, or a subdomain of it, sign in through this provider."
        >
          <Input
            id={ids.domain}
            name="domain"
            defaultValue={provider?.domain}
            placeholder="your-company.com"
            autoCapitalize="none"
            required
          />
        </Field>
        {advanced ? (
          <Field
            label="Discovery URL"
            htmlFor={ids.discovery}
            optional
            hint="Only if it isn't the issuer URL followed by /.well-known/openid-configuration."
          >
            <Input
              id={ids.discovery}
              name="discoveryUrl"
              type="url"
              defaultValue={provider?.discoveryUrl ?? ""}
            />
          </Field>
        ) : (
          <Button
            variant="link"
            className="justify-self-start text-[13px]"
            onClick={() => setAdvanced(true)}
          >
            My provider has a different discovery URL
          </Button>
        )}
        <div className="actions">
          <Button type="submit" loading={busy} disabled={busy}>
            {provider ? "Save changes" : "Save provider"}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

function DomainPanel({
  settings,
  busy,
  onCheck,
}: {
  settings: SsoSettings;
  busy: boolean;
  onCheck: () => void;
}) {
  const provider = settings.provider;
  if (!provider) return null;
  return (
    <Panel title="3. Prove you own the domain">
      <StatusRow
        label={provider.domain}
        status={
          provider.domainVerified ? (
            <Badge variant="success">Verified</Badge>
          ) : (
            <Badge variant="warning">Not verified</Badge>
          )
        }
      />
      {provider.domainVerified ? (
        <p className="text-[13px] text-muted-foreground leading-[1.55]">
          Anyone whose email ends in {provider.domain} can choose “Sign in with
          SSO” on the sign-in page. The first time they do, they join this
          organisation as members.
        </p>
      ) : provider.domainRecord ? (
        <>
          <p className="text-[13px] text-muted-foreground leading-[1.55]">
            Nobody is sent to your provider until the domain is proven. Add this
            TXT record at your DNS host, then check it here. The record can take
            a few minutes to show up.
          </p>
          <Copyable
            label="TXT record name"
            value={provider.domainRecord.name}
          />
          <Copyable
            label="TXT record value"
            value={provider.domainRecord.value}
          />
          <div className="actions">
            <Button onClick={onCheck} loading={busy} disabled={busy}>
              Check the record
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-[13px] text-muted-foreground leading-[1.55]">
            The TXT record expires a week after it's made, and this one has.
            Make a new one, add it at your DNS host, then check it here.
          </p>
          <div className="actions">
            <Button onClick={onCheck} loading={busy} disabled={busy}>
              Make a new record
            </Button>
          </div>
        </>
      )}
    </Panel>
  );
}

function RequirePanel({
  settings,
  busy,
  onChange,
}: {
  settings: SsoSettings;
  busy: boolean;
  onChange: (required: boolean) => void;
}) {
  const id = useId();
  const provider = settings.provider;
  if (!provider) return null;
  return (
    <Panel title="4. Require single sign-on">
      <div className="flex items-start justify-between gap-4">
        <label htmlFor={id} className="grid min-w-0 flex-1 gap-1">
          <span className="font-[550] text-[14px] text-foreground">
            Only sign in with SSO for {provider.domain}
          </span>
          <span className="text-[13px] text-muted-foreground leading-[1.55]">
            Anyone whose email ends in {provider.domain} can only sign in or
            sign up through your provider: no password, email link, passkey,
            Google or GitHub. Turning it on signs them out. Owners keep every
            way in, so a problem with your provider can't lock you out.
          </span>
        </label>
        <Switch
          id={id}
          checked={provider.requireSso}
          disabled={busy || !provider.domainVerified}
          onCheckedChange={onChange}
          aria-label="Require single sign-on"
        />
      </div>
      {!provider.domainVerified && (
        <Alert tone="neutral">Verify the domain first.</Alert>
      )}
    </Panel>
  );
}

function StatusRow({ label, status }: { label: string; status: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="font-[550] font-mono text-[13px] text-foreground">
        {label}
      </span>
      {status}
    </div>
  );
}
