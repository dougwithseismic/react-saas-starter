/*
 * Access tokens (PRD 46): let Claude Code, Cursor or a script use the app's
 * MCP tools as you, without a browser. Better Auth's API key plugin keeps the
 * tokens; the server accepts them on the MCP endpoint and nowhere else.
 */
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  ConfirmAction,
  Field,
  Input,
  ListRow,
  RadioCards,
  Skeleton,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Plus } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { QueryError } from "../../components/query-state";
import { authClient, unwrap } from "../../lib/auth-client";
import { agentToolsOptions } from "../agent-tools/queries";
import { relativeTime, useAccountAction } from "./shared";

const tokensKey = ["account", "tokens"] as const;
const day = 86_400;
const expiries = [
  { value: "30", label: "30 days", description: "For trying something out" },
  { value: "90", label: "90 days", description: "A good default" },
  { value: "365", label: "1 year", description: "For a long-running setup" },
  { value: "never", label: "No expiry", description: "Until you revoke it" },
];
const soon = 7 * day * 1000;

/** The MCP server's name in an agent's config: the site's own name. */
export function serverName(endpoint: string) {
  const labels = new URL(endpoint).hostname.split(".");
  return (
    labels.find((label) => !["www", "app", "mcp", "api"].includes(label)) ??
    "app"
  );
}

/**
 * The Claude Code command that connects to the MCP endpoint with a token.
 * `user` scope makes the server every folder's, for a run on a schedule.
 */
export function claudeCommand(endpoint: string, token: string, scope?: "user") {
  return `claude mcp add${scope ? ` --scope ${scope}` : ""} --transport http ${serverName(endpoint)} ${endpoint} --header "Authorization: Bearer ${token}"`;
}

/** Text with a copy button, for the token and the connect snippets. */
export function CopyBlock({
  value,
  label,
  multiline = false,
  prose = false,
  compact = false,
}: {
  value: string;
  label: string;
  multiline?: boolean;
  /** A sentence rather than code: the body font, wrapped between words. */
  prose?: boolean;
  /** Only the icon on the button, for narrow panels. */
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-start gap-2 rounded-lg border border-(--fr-card-border) bg-(--fr-input) p-2.5">
      <pre
        className={`min-w-0 flex-1 text-[12px] text-foreground leading-[1.6] ${prose ? "whitespace-pre-wrap break-words font-sans" : multiline ? "whitespace-pre-wrap break-all font-mono" : "overflow-x-auto font-mono"}`}
      >
        {value}
      </pre>
      <Button
        size="sm"
        variant="ghost"
        aria-label={label}
        onClick={() => {
          void navigator.clipboard
            ?.writeText(value)
            .then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            })
            .catch(() => setCopied(false));
        }}
      >
        {copied ? <Check /> : <Copy />}
        {!compact && (copied ? "Copied" : "Copy")}
      </Button>
    </div>
  );
}

/** The new token, shown once, with how to connect an agent using it. */
function Reveal({
  token,
  name,
  endpoint,
  onDone,
}: {
  token: string;
  name: string;
  endpoint: string;
  onDone: () => void;
}) {
  const server = serverName(endpoint);
  const claude = claudeCommand(endpoint, token);
  const json = JSON.stringify(
    {
      mcpServers: {
        [server]: {
          url: endpoint,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    },
    null,
    2,
  );
  return (
    <section aria-label="Your new token" className="grid gap-3">
      <Alert tone="success" title={`Copy “${name}” now`}>
        This is the only time it's shown. If you lose it, revoke it and make
        another.
      </Alert>
      <CopyBlock value={token} label="Copy the token" />
      <div className="grid gap-1.5">
        <span className="font-[550] text-foreground">Connect Claude Code</span>
        <CopyBlock
          value={claude}
          label="Copy the Claude Code command"
          multiline
        />
      </div>
      <div className="grid gap-1.5">
        <span className="font-[550] text-foreground">
          Cursor, VS Code and other MCP clients
        </span>
        <CopyBlock value={json} label="Copy the MCP config" />
      </div>
      <div className="flex justify-end">
        <Button onClick={onDone}>I've copied it</Button>
      </div>
    </section>
  );
}

function NewToken({
  onMade,
  onCancel,
}: {
  onMade: (made: { key: string; name: string }) => void;
  onCancel: () => void;
}) {
  const nameId = useId();
  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState("90");
  const [error, setError] = useState<string | null>(null);
  const make = useAccountAction(
    async (input: { name: string; expiresIn: number | null }) =>
      unwrap(await authClient.apiKey.create(input)),
    {
      onSuccess: (made) => {
        if (made) onMade({ key: made.key, name: made.name ?? "" });
      },
    },
  );
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Name it after where it'll be used");
      return;
    }
    setError(null);
    make.mutate({
      name: trimmed,
      expiresIn: expiry === "never" ? null : Number(expiry) * day,
    });
  };
  return (
    <form
      noValidate
      onSubmit={submit}
      aria-label="New token"
      className="grid gap-4 rounded-lg border border-(--fr-card-border) p-4"
    >
      <Field
        label="Name"
        htmlFor={nameId}
        hint="Where it'll be used, so you know which to revoke later."
        error={error}
      >
        <Input
          id={nameId}
          value={name}
          maxLength={60}
          autoFocus
          autoComplete="off"
          placeholder="Claude Code on my laptop"
          onChange={(event) => {
            setName(event.target.value);
            if (error) setError(null);
          }}
        />
      </Field>
      <Field label="Expires">
        <RadioCards
          aria-label="Expires"
          value={expiry}
          onValueChange={setExpiry}
          options={expiries}
        />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={make.isPending}>
          Make token
        </Button>
      </div>
    </form>
  );
}

function expiryText(expiresAt: Date | string | null) {
  if (!expiresAt) return "No expiry";
  const at = new Date(expiresAt);
  return at.getTime() < Date.now()
    ? `Expired ${relativeTime(at)}`
    : `Expires ${relativeTime(at)}`;
}

export function TokensTab({ userId }: { userId: string }) {
  const tools = useQuery(agentToolsOptions(userId));
  const tokens = useQuery({
    queryKey: tokensKey,
    queryFn: async ({ signal }) =>
      unwrap(await authClient.apiKey.list({ fetchOptions: { signal } })),
  });
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState<{ key: string; name: string } | null>(null);
  const revoke = useAccountAction(
    async (keyId: string) => unwrap(await authClient.apiKey.delete({ keyId })),
    { success: "Token revoked. Anything using it has stopped working." },
  );
  const endpoint =
    tools.data?.mcpUrl ??
    `${window.location.origin}${tools.data?.mcpPath ?? "/api/mcp"}`;
  const list = [...(tokens.data?.apiKeys ?? [])].sort(
    (a, b) => +new Date(b.createdAt) - +new Date(a.createdAt),
  );
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader
          icon={<KeyRound />}
          title="Access tokens"
          description="Let Claude Code, Cursor or your own scripts use this app's tools as you. Treat a token like a password."
          action={
            !making &&
            !made && (
              <Button size="sm" onClick={() => setMaking(true)}>
                <Plus /> New token
              </Button>
            )
          }
        />
        <CardContent className="grid gap-4">
          {made ? (
            <Reveal
              token={made.key}
              name={made.name}
              endpoint={endpoint}
              onDone={() => setMade(null)}
            />
          ) : (
            making && (
              <NewToken
                onCancel={() => setMaking(false)}
                onMade={(token) => {
                  setMaking(false);
                  setMade(token);
                }}
              />
            )
          )}
          {tokens.isError ? (
            <QueryError
              error={tokens.error}
              retry={() => void tokens.refetch()}
            />
          ) : tokens.isPending ? (
            <Skeleton className="h-24" />
          ) : list.length === 0 ? (
            !making &&
            !made && (
              <div className="grid justify-items-center gap-2 rounded-lg border border-(--fr-card-border) border-dashed px-4 py-8 text-center">
                <p className="text-foreground">No tokens yet</p>
                <p className="max-w-[44ch] text-(--fr-text-muted) leading-[1.6]">
                  Make one to connect an agent. It can do what you can do here,
                  through the same tools the app offers in the browser.
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setMaking(true)}
                >
                  <Plus /> Make your first token
                </Button>
              </div>
            )
          ) : (
            <ul
              aria-label="Your tokens"
              className="divide-y divide-(--fr-card-border) rounded-lg border border-(--fr-card-border)"
            >
              {list.map((token) => {
                const expiresAt = token.expiresAt
                  ? new Date(token.expiresAt).getTime()
                  : null;
                const expired = expiresAt !== null && expiresAt < Date.now();
                const ending =
                  expiresAt !== null &&
                  !expired &&
                  expiresAt - Date.now() < soon;
                const label = token.name ?? "Unnamed token";
                return (
                  <li key={token.id} aria-label={label}>
                    <ListRow
                      leading={
                        <span className="flex size-8 items-center justify-center rounded-lg bg-(--fr-input) text-muted-foreground [&_svg]:size-4">
                          <KeyRound />
                        </span>
                      }
                      title={
                        <span className="flex items-center gap-2">
                          {label}
                          {expired && (
                            <Badge variant="destructive">Expired</Badge>
                          )}
                          {ending && <Badge variant="warning">Ends soon</Badge>}
                        </span>
                      }
                      description={
                        // Wraps on narrow screens rather than losing the expiry.
                        <span className="whitespace-normal">
                          {[
                            token.start ? `${token.start}…` : null,
                            token.lastRequest
                              ? `Last used ${relativeTime(token.lastRequest)}`
                              : "Never used",
                            expiryText(token.expiresAt),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      }
                      trailing={
                        <ConfirmAction
                          title={`Revoke “${label}”?`}
                          description="Anything using it stops working straight away. This can't be undone."
                          confirmLabel="Revoke token"
                          disabled={
                            revoke.isPending && revoke.variables === token.id
                          }
                          onConfirm={() => revoke.mutate(token.id)}
                        >
                          Revoke
                        </ConfirmAction>
                      }
                    />
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-(--fr-text-muted) leading-[1.6]">
            Tokens only work with the MCP endpoint, never to sign in. Tools run
            with your role, and making or revoking a token is recorded.
          </p>
          <div className="grid gap-1.5">
            <span className="font-[550] text-foreground">MCP endpoint</span>
            <CopyBlock value={endpoint} label="Copy the MCP endpoint" />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
