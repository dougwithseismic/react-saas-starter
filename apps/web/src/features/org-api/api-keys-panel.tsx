/*
 * Organisation API keys panel (PRD 164 + PRD 173): lets owners and admins
 * create scoped Bearer API keys (`org_live_...` / `org_test_...`) with
 * fine-grained Customer API v1 scopes, one-click presets, optional IP/CIDR
 * allowlists, and per-key rate limits, inspect keys in a DataTable, and
 * revoke keys.
 */
import {
  customerApiV1DocsPath,
  type OrgApiKey,
  type OrgApiKeyCreated,
  type OrgApiKeyPresetId,
  type OrgApiKeyScope,
  orgApiKeyCreatedSchema,
  orgApiKeyCreateSchema,
  orgApiKeyGranularScopes,
  orgApiKeyLimits,
  orgApiKeyPresets,
  orgApiKeyRevokeSchema,
  orgApiKeyScopeInfo,
} from "@repo/contracts";
import {
  Alert,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  CheckboxField,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Panel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  ExternalLink,
  Gauge,
  KeyRound,
  Plus,
  Shield,
  Trash2,
} from "lucide-react";
import { type FormEvent, useId, useMemo, useState } from "react";
import { post, remove } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { CopyBlock } from "../account/tokens";
import { orgApiBasePath, orgApiKey } from "./queries";

const columnHelper = createDataTableColumnHelper<OrgApiKey>();

const statusBadge = {
  active: { label: "Active", variant: "success" },
  expired: { label: "Expired", variant: "warning" },
  revoked: { label: "Revoked", variant: "neutral" },
} as const;

const expiryChoices = [
  { value: "never", label: "Never expires" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "180", label: "180 days" },
  { value: "365", label: "1 year" },
] as const;

const legacyScopes = [
  "read",
  "write",
] as const satisfies readonly OrgApiKeyScope[];

const presetOrder: readonly OrgApiKeyPresetId[] = [
  "read_only",
  "credits_billing",
  "webhooks_ops",
  "full_api_mcp",
];

function parseIpEntries(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function CustomerApiQuickstartCard() {
  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://your-site.example";
  const curlSnippet = `curl -H "Authorization: Bearer org_live_..." \\\n  ${origin}/api/v1/me`;

  return (
    <Panel title="Customer API v1 Quickstart">
      <div className="grid gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <p className="max-w-2xl text-[13px] text-muted-foreground leading-[1.55]">
            Authenticate programmatic requests to <code>/api/v1/*</code> with
            any active organisation API key. Every key supports fine-grained
            resource scopes, optional IP/CIDR allowlists, per-key rate limits,
            and <code>Idempotency-Key</code> retries on mutating calls.
          </p>
          <a
            href={customerApiV1DocsPath}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-3 font-[550] text-[12px] text-foreground no-underline transition-colors hover:bg-muted"
          >
            <BookOpen className="size-3.5" />
            API v1 Reference
            <ExternalLink className="size-3 text-muted-foreground" />
          </a>
        </div>
        <CopyBlock
          value={curlSnippet}
          label="Copy Customer API v1 cURL quickstart"
          multiline
        />
      </div>
    </Panel>
  );
}

export function ApiKeysPanel({
  organizationId,
  keys,
  entitled,
  canManage,
}: {
  organizationId: string;
  keys: OrgApiKey[];
  entitled: boolean;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [createdKey, setCreatedKey] = useState<OrgApiKeyCreated | null>(null);
  const [revoking, setRevoking] = useState<OrgApiKey | null>(null);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: orgApiKey(organizationId) });

  const revokeMutation = useMutation({
    mutationFn: (keyId: string) =>
      remove(
        `${orgApiBasePath(organizationId)}/api-keys/${encodeURIComponent(keyId)}`,
        orgApiKeyRevokeSchema,
      ),
    onSuccess: () => {
      void refresh();
      toast.success("API key revoked");
      setRevoking(null);
    },
    onError: (error) => toast.error(error.message),
  });

  const columns = useMemo(
    () => [
      columnHelper.accessor("name", {
        header: "Name",
        cell: ({ row }) => (
          <div className="grid gap-0.5">
            <span className="font-[550] text-foreground">
              {row.original.name}
            </span>
            {row.original.expiresAt && (
              <span className="text-[12px] text-muted-foreground">
                Expires {new Date(row.original.expiresAt).toLocaleDateString()}
              </span>
            )}
          </div>
        ),
      }),
      columnHelper.accessor("prefix", {
        header: "Key prefix",
        cell: ({ getValue }) => (
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">
            {getValue()}…
          </code>
        ),
      }),
      columnHelper.accessor("scopes", {
        header: "Scopes",
        enableSorting: false,
        cell: ({ getValue }) => {
          const all = getValue();
          const shown = all.slice(0, 4);
          const extra = all.length - shown.length;
          return (
            <div className="flex flex-wrap gap-1">
              {shown.map((scope) => (
                <Badge key={scope} variant="neutral">
                  {scope}
                </Badge>
              ))}
              {extra > 0 && (
                <Badge variant="neutral" title={all.join(", ")}>
                  +{extra} more
                </Badge>
              )}
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "controls",
        header: "Access controls",
        cell: ({ row }) => {
          const ips = row.original.allowedIps ?? [];
          const rpm =
            row.original.rateLimitPerMinute ?? orgApiKeyLimits.rateLimitDefault;
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                variant={ips.length > 0 ? "tint" : "neutral"}
                title={ips.length > 0 ? ips.join(", ") : "Any IP address"}
              >
                <Shield className="mr-1 inline size-3" />
                {ips.length > 0
                  ? `${ips.length} IP ${ips.length === 1 ? "rule" : "rules"}`
                  : "Any IP"}
              </Badge>
              <Badge variant="neutral">
                <Gauge className="mr-1 inline size-3" />
                {rpm}/min
              </Badge>
            </div>
          );
        },
      }),
      columnHelper.accessor("lastUsedAt", {
        header: "Last used",
        cell: ({ row }) => {
          const value = row.original.lastUsedAt;
          const ip = row.original.lastUsedIp;
          return (
            <div className="grid gap-0.5 whitespace-nowrap text-muted-foreground">
              <span>{value ? relativeTime(value) : "Never"}</span>
              {ip && (
                <span className="font-mono text-[11px] opacity-80">{ip}</span>
              )}
            </div>
          );
        },
      }),
      columnHelper.accessor("status", {
        header: "Status",
        cell: ({ getValue }) => {
          const badge = statusBadge[getValue()];
          return <Badge variant={badge.variant}>{badge.label}</Badge>;
        },
      }),
      columnHelper.display({
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const key = row.original;
          if (key.status === "revoked") return null;
          return (
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="secondary"
                disabled={!canManage}
                onClick={() => setRevoking(key)}
              >
                <Trash2 className="size-3.5" />
                Revoke
              </Button>
            </div>
          );
        },
      }),
    ],
    [canManage],
  );

  return (
    <Panel title="API keys">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted-foreground">
          Create scoped Bearer tokens for calling <code>/api/v1/*</code> and{" "}
          <code>/api/app/*</code> endpoints on behalf of this organisation.
        </p>
        {entitled && (
          <Button
            size="sm"
            disabled={!canManage}
            onClick={() => {
              setCreatedKey(null);
              setCreateOpen(true);
            }}
          >
            <Plus className="size-3.5" />
            Create API key
          </Button>
        )}
      </div>
      {keys.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-border border-dashed px-6 py-8 text-center">
          <KeyRound className="size-6 text-muted-foreground" />
          <p className="font-[550] text-foreground">No API keys yet</p>
          <p className="max-w-md text-[13px] text-muted-foreground">
            Generate an organisation-scoped API key to authenticate scripts and
            backend services against <code>/api/v1/*</code> and{" "}
            <code>/api/app/*</code>.
          </p>
          {entitled && (
            <Button
              size="sm"
              className="mt-1"
              disabled={!canManage}
              onClick={() => {
                setCreatedKey(null);
                setCreateOpen(true);
              }}
            >
              <Plus className="size-3.5" />
              Create API key
            </Button>
          )}
        </div>
      ) : (
        <DataTable
          data={keys}
          columns={columns}
          getRowId={(row) => row.id}
          pageSize={10}
          searchPlaceholder="Filter API keys…"
          searchLabel="Filter API keys"
          globalFilterFn={(row, query) => {
            const needle = query.toLowerCase();
            return (
              row.name.toLowerCase().includes(needle) ||
              row.prefix.toLowerCase().includes(needle) ||
              row.scopes.some((s) => s.toLowerCase().includes(needle)) ||
              (row.allowedIps ?? []).some((ip) =>
                ip.toLowerCase().includes(needle),
              )
            );
          }}
        />
      )}

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) setCreatedKey(null);
        }}
      >
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          {createdKey ? (
            <>
              <DialogTitle>Copy your API key now</DialogTitle>
              <DialogDescription>
                Store this secret safely. For security, it will never be shown
                again after you close this dialog.
              </DialogDescription>
              <div className="grid gap-3">
                <Alert tone="warning" title="Shown once only">
                  If you lose this key, revoke it and generate a new one. Never
                  commit it to version control or expose it in browser code.
                </Alert>
                <CopyBlock
                  value={createdKey.token}
                  label="Copy API key token"
                />
                <CopyBlock
                  value={`curl -H "Authorization: Bearer ${createdKey.token}" ${window.location.origin}/api/v1/me`}
                  label="Copy cURL example"
                  multiline
                />
              </div>
              <DialogFooter>
                <Button
                  onClick={() => {
                    setCreateOpen(false);
                    setCreatedKey(null);
                  }}
                >
                  I've copied it
                </Button>
              </DialogFooter>
            </>
          ) : (
            <CreateKeyForm
              organizationId={organizationId}
              onCreated={(created) => {
                void refresh();
                setCreatedKey(created);
              }}
              onCancel={() => setCreateOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(revoking)}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Revoke "{revoking?.name}"?</AlertDialogTitle>
          <AlertDialogDescription>
            Any integration using <code>{revoking?.prefix}…</code> will
            immediately receive 401 Unauthorized. This cannot be undone.
          </AlertDialogDescription>
          <DialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="danger"
              disabled={revokeMutation.isPending}
              onClick={() => {
                if (revoking) revokeMutation.mutate(revoking.id);
              }}
            >
              Revoke key
            </AlertDialogAction>
          </DialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  );
}

function CreateKeyForm({
  organizationId,
  onCreated,
  onCancel,
}: {
  organizationId: string;
  onCreated: (created: OrgApiKeyCreated) => void;
  onCancel: () => void;
}) {
  const nameId = useId();
  const ipAllowlistId = useId();
  const rateLimitId = useId();
  const expiryId = useId();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<OrgApiKeyScope[]>([
    ...orgApiKeyPresets.read_only.scopes,
  ]);
  const [allowedIpsText, setAllowedIpsText] = useState("");
  const [rateLimitText, setRateLimitText] = useState(
    String(orgApiKeyLimits.rateLimitDefault),
  );
  const [expiry, setExpiry] = useState("never");
  const [errors, setErrors] = useState<{
    name?: string;
    scopes?: string;
    allowedIps?: string;
    rateLimitPerMinute?: string;
  }>({});

  const createMutation = useMutation({
    mutationFn: (input: {
      name: string;
      scopes: OrgApiKeyScope[];
      allowedIps: string[];
      rateLimitPerMinute: number;
      expiresInDays: number | null;
    }) =>
      post(
        `${orgApiBasePath(organizationId)}/api-keys`,
        orgApiKeyCreatedSchema,
        input,
      ),
    onSuccess: (created) => {
      toast.success("API key created");
      onCreated(created);
    },
    onError: (error) => setErrors({ name: error.message }),
  });

  const toggleScope = (scope: OrgApiKeyScope, checked: boolean) => {
    setScopes((current) =>
      checked
        ? [...new Set([...current, scope])]
        : current.filter((entry) => entry !== scope),
    );
    if (errors.scopes) setErrors((prev) => ({ ...prev, scopes: undefined }));
  };

  const applyPreset = (presetId: OrgApiKeyPresetId) => {
    setScopes([...orgApiKeyPresets[presetId].scopes]);
    if (errors.scopes) setErrors((prev) => ({ ...prev, scopes: undefined }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const expiresInDays = expiry !== "never" ? Number(expiry) : null;
    const allowedIps = parseIpEntries(allowedIpsText);
    const rateLimitPerMinute = Number(rateLimitText);
    const parsed = orgApiKeyCreateSchema.safeParse({
      name,
      scopes,
      allowedIps,
      rateLimitPerMinute,
      expiresInDays,
    });
    if (!parsed.success) {
      const next: typeof errors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "scopes") next.scopes ??= issue.message;
        else if (key === "allowedIps") next.allowedIps ??= issue.message;
        else if (key === "rateLimitPerMinute")
          next.rateLimitPerMinute ??= issue.message;
        else next.name ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setErrors({});
    createMutation.mutate({
      name: parsed.data.name,
      scopes: parsed.data.scopes,
      allowedIps: parsed.data.allowedIps,
      rateLimitPerMinute: parsed.data.rateLimitPerMinute,
      expiresInDays: parsed.data.expiresInDays ?? null,
    });
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-label="Create API key"
      className="grid gap-4"
    >
      <DialogTitle>Create API key</DialogTitle>
      <DialogDescription>
        Keys authenticate programmatic requests to <code>/api/v1/*</code> and{" "}
        <code>/api/app/*</code> for this organisation.
      </DialogDescription>
      <Field label="Key name" htmlFor={nameId} error={errors.name}>
        <Input
          id={nameId}
          value={name}
          autoFocus
          maxLength={orgApiKeyLimits.nameMax}
          placeholder="Production backend"
          onChange={(event) => {
            setName(event.target.value);
            if (errors.name) setErrors({ ...errors, name: undefined });
          }}
        />
      </Field>

      <div className="grid gap-2">
        <span className="font-[550] text-[12px] text-muted-foreground">
          Quick presets
        </span>
        <div className="flex flex-wrap gap-1.5">
          {presetOrder.map((presetId) => {
            const preset = orgApiKeyPresets[presetId];
            return (
              <Button
                key={presetId}
                type="button"
                size="sm"
                variant="secondary"
                title={preset.description}
                onClick={() => applyPreset(presetId)}
              >
                {preset.label}
              </Button>
            );
          })}
        </div>
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1 font-[550] text-foreground">
          Granular scopes
        </legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {orgApiKeyGranularScopes.map((scope) => (
            <CheckboxField
              key={scope}
              label={orgApiKeyScopeInfo[scope].label}
              description={orgApiKeyScopeInfo[scope].description}
              checked={scopes.includes(scope)}
              onCheckedChange={(checked) =>
                toggleScope(scope, checked === true)
              }
            />
          ))}
        </div>
        <div className="mt-2 grid gap-2 border-border border-t pt-2.5">
          <span className="font-[550] text-[12px] text-muted-foreground">
            Legacy broad scopes (<code>/api/app/*</code> &amp; wildcard)
          </span>
          <div className="grid gap-2 sm:grid-cols-2">
            {legacyScopes.map((scope) => (
              <CheckboxField
                key={scope}
                label={orgApiKeyScopeInfo[scope].label}
                description={orgApiKeyScopeInfo[scope].description}
                checked={scopes.includes(scope)}
                onCheckedChange={(checked) =>
                  toggleScope(scope, checked === true)
                }
              />
            ))}
          </div>
        </div>
        {errors.scopes && (
          <p role="alert" className="text-[13px] text-destructive">
            {errors.scopes}
          </p>
        )}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Rate limit (requests / minute)"
          htmlFor={rateLimitId}
          hint={`Between ${orgApiKeyLimits.rateLimitMin} and ${orgApiKeyLimits.rateLimitMax} req/min.`}
          error={errors.rateLimitPerMinute}
        >
          <Input
            id={rateLimitId}
            type="number"
            min={orgApiKeyLimits.rateLimitMin}
            max={orgApiKeyLimits.rateLimitMax}
            value={rateLimitText}
            onChange={(event) => {
              setRateLimitText(event.target.value);
              if (errors.rateLimitPerMinute) {
                setErrors({ ...errors, rateLimitPerMinute: undefined });
              }
            }}
          />
        </Field>

        <Field
          label="Expiration"
          htmlFor={expiryId}
          hint="Optional. Expired keys automatically stop working."
        >
          <Select value={expiry} onValueChange={setExpiry}>
            <SelectTrigger id={expiryId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {expiryChoices.map((choice) => (
                <SelectItem key={choice.value} value={choice.value}>
                  {choice.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      <Field
        label="IP allowlist"
        htmlFor={ipAllowlistId}
        optional
        hint="Comma- or newline-separated IPv4, IPv6, or CIDR ranges (e.g. 203.0.113.0/24). Leave blank to allow any IP."
        error={errors.allowedIps}
      >
        <Textarea
          id={ipAllowlistId}
          rows={2}
          value={allowedIpsText}
          placeholder={"203.0.113.10\n198.51.100.0/24"}
          onChange={(event) => {
            setAllowedIpsText(event.target.value);
            if (errors.allowedIps) {
              setErrors({ ...errors, allowedIps: undefined });
            }
          }}
        />
      </Field>

      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={createMutation.isPending}>
          Create key
        </Button>
      </DialogFooter>
    </form>
  );
}
