import {
  type AdminApiKey,
  type AdminApiKeyCreated,
  type AdminApiKeyScope,
  adminApiKeyCreatedSchema,
  adminApiKeyLimits,
  adminApiKeyPresets,
  adminApiKeyRevokeAllSchema,
  adminApiKeyRevokeSchema,
  adminApiKeyScopeInfo,
  adminApiKeyScopes,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ConfirmAction,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Input,
  KpiCard,
  KpiGrid,
  Panel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { adminApiKeysOptions } from "./queries";

const keyCol = createDataTableColumnHelper<AdminApiKey>();

const expiryOptions = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days (recommended)" },
  { value: "180", label: "180 days" },
  { value: "365", label: "1 year" },
  { value: "never", label: "Never expires" },
] as const;

const scopeGroups = [
  "General",
  "Content & site",
  "Commerce",
  "Growth",
  "Billing & customers",
  "Observability",
  "Operations",
  "Privileged",
] as const;

function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function statusVariant(
  status: AdminApiKey["status"],
): "success" | "neutral" | "destructive" {
  if (status === "active") return "success";
  if (status === "revoked") return "destructive";
  return "neutral";
}

function scopeVariant(
  scope: AdminApiKeyScope,
): "neutral" | "tint" | "destructive" {
  const risk = adminApiKeyScopeInfo[scope].risk;
  if (risk === "destructive") return "destructive";
  if (risk === "write") return "tint";
  return "neutral";
}

function CopySnippet({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      {copied ? "Copied" : label}
    </Button>
  );
}

export function AdminApiKeysSection({ readOnly }: { readOnly: boolean }) {
  const queryClient = useQueryClient();
  const query = useQuery(adminApiKeysOptions);
  const [createOpen, setCreateOpen] = useState(false);
  const [createdKey, setCreatedKey] = useState<AdminApiKeyCreated | null>(null);

  const revokeMutation = useMutation({
    mutationFn: (keyId: string) =>
      post(
        `/api/admin/api-keys/${encodeURIComponent(keyId)}`,
        adminApiKeyRevokeSchema,
        {},
        "DELETE",
      ),
    onSuccess: () => {
      toast.success("Admin API key revoked");
      void queryClient.invalidateQueries({
        queryKey: adminApiKeysOptions.queryKey,
      });
    },
    onError: (err) => toast.error(err.message),
  });

  const revokeAllMutation = useMutation({
    mutationFn: () =>
      post("/api/admin/api-keys/revoke-all", adminApiKeyRevokeAllSchema, {}),
    onSuccess: ({ revokedCount }) => {
      toast.success(
        revokedCount === 1
          ? "Revoked 1 active admin API key"
          : `Revoked ${revokedCount} active admin API keys`,
      );
      setCreatedKey(null);
      void queryClient.invalidateQueries({
        queryKey: adminApiKeysOptions.queryKey,
      });
    },
    onError: (err) => toast.error(err.message),
  });

  const keys = query.data?.keys ?? [];
  const activeCount = useMemo(
    () => keys.filter((k) => k.status === "active").length,
    [keys],
  );
  const expiringSoonCount = useMemo(() => {
    const cutoff = Date.now() + 14 * 86_400_000;
    return keys.filter(
      (k) =>
        k.status === "active" &&
        k.expiresAt !== null &&
        new Date(k.expiresAt).getTime() <= cutoff,
    ).length;
  }, [keys]);
  const inactiveCount = keys.length - activeCount;

  const columns = useMemo(
    () => [
      keyCol.accessor("name", {
        header: "Key",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="grid min-w-0 gap-0.5">
              <span className="truncate font-[550] text-foreground">
                {item.name}
              </span>
              <span className="truncate font-mono text-[11px] text-(--fr-text-muted)">
                {item.prefix}…
                {item.createdByEmail ? ` · ${item.createdByEmail}` : ""}
              </span>
            </div>
          );
        },
      }),
      keyCol.accessor((row) => row.scopes.join(" "), {
        id: "scopes",
        header: "Scopes",
        enableSorting: false,
        cell: ({ row }) => {
          const scopes = row.original.scopes;
          const visible = scopes.slice(0, 3);
          const extra = scopes.length - visible.length;
          return (
            <div className="flex flex-wrap gap-1">
              {visible.map((scope) => (
                <Badge key={scope} variant={scopeVariant(scope)}>
                  {scope}
                </Badge>
              ))}
              {extra > 0 && <Badge variant="neutral">+{extra} more</Badge>}
            </div>
          );
        },
      }),
      keyCol.accessor("rateLimitPerMinute", {
        header: "Guardrails",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="grid gap-0.5 text-[12px]">
              <span className="tabular-nums text-foreground">
                {item.rateLimitPerMinute}/min
              </span>
              <span className="text-(--fr-text-muted)">
                {item.allowedIps.length > 0
                  ? `${item.allowedIps.length} IP ${item.allowedIps.length === 1 ? "rule" : "rules"}`
                  : "Any IP"}
              </span>
            </div>
          );
        },
      }),
      keyCol.accessor("lastUsedAt", {
        header: "Last used",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="grid gap-0.5 text-[12px]">
              <span className="tabular-nums">
                {formatShortDate(item.lastUsedAt)}
              </span>
              {item.lastUsedIp && (
                <span className="font-mono text-[11px] text-(--fr-text-muted)">
                  {item.lastUsedIp}
                </span>
              )}
            </div>
          );
        },
      }),
      keyCol.accessor("expiresAt", {
        header: "Expires",
        cell: ({ row }) => (
          <span className="tabular-nums text-[12px]">
            {row.original.expiresAt
              ? formatShortDate(row.original.expiresAt)
              : "Never"}
          </span>
        ),
      }),
      keyCol.accessor("status", {
        header: "Status",
        cell: ({ row }) => (
          <Badge variant={statusVariant(row.original.status)}>
            {row.original.status}
          </Badge>
        ),
      }),
      keyCol.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          if (item.status !== "active") return null;
          return (
            <ConfirmAction
              size="sm"
              disabled={readOnly || revokeMutation.isPending}
              title={`Revoke "${item.name}"?`}
              description="Any script or MCP client using this key will immediately receive 401 Unauthorized."
              confirmLabel="Revoke key"
              onConfirm={() => revokeMutation.mutate(item.id)}
            >
              <Trash2 className="size-3.5" />
              Revoke
            </ConfirmAction>
          );
        },
      }),
    ],
    [readOnly, revokeMutation],
  );

  if (query.isPending) return <Loading />;
  if (query.isError) {
    return <QueryError error={query.error} retry={() => query.refetch()} />;
  }

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://your-app";
  const mcpEndpoint = query.data.mcpUrl || `${origin}/api/mcp`;

  return (
    <div className="grid gap-5">
      <KpiGrid columns={3}>
        <KpiCard
          label="Active admin keys"
          value={activeCount}
          hint={`Limit ${adminApiKeyLimits.maxKeys} active keys`}
        />
        <KpiCard
          label="Expiring in 14 days"
          value={expiringSoonCount}
          tone={expiringSoonCount > 0 ? "warning" : "default"}
          hint="Rotate before expiry"
        />
        <KpiCard
          label="Revoked or expired"
          value={inactiveCount}
          hint="Kept for audit history"
        />
      </KpiGrid>

      {createdKey && (
        <Alert tone="success" title="Copy your new Admin API key now">
          <div className="mt-2 grid gap-3">
            <p className="text-[12px] text-(--fr-text-muted)">
              For security, this token is shown once and stored only as a
              SHA-256 hash. Store it in your secrets manager.
            </p>
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-(--fr-input) px-3 py-2 font-mono text-[12px]">
              <span className="min-w-0 flex-1 break-all text-foreground">
                {createdKey.token}
              </span>
              <CopySnippet text={createdKey.token} label="Copy key" />
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <div className="grid gap-1.5 rounded-md border border-border bg-background p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-[550] text-[12px]">
                    REST API quickstart
                  </span>
                  <CopySnippet
                    text={`curl -H "Authorization: Bearer ${createdKey.token}" ${origin}/api/admin/overview`}
                    label="Copy curl"
                  />
                </div>
                <pre className="overflow-x-auto font-mono text-[11px] text-(--fr-text-muted)">
                  {`curl -H "Authorization: Bearer ${createdKey.prefix}..." \\\n  ${origin}/api/admin/overview`}
                </pre>
              </div>
              {createdKey.scopes.includes("mcp:invoke") && (
                <div className="grid gap-1.5 rounded-md border border-border bg-background p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-[550] text-[12px]">
                      Scoped Admin MCP
                    </span>
                    <CopySnippet
                      text={`claude mcp add --transport http admin-app ${mcpEndpoint} --header "Authorization: Bearer ${createdKey.token}"`}
                      label="Copy command"
                    />
                  </div>
                  <pre className="overflow-x-auto font-mono text-[11px] text-(--fr-text-muted)">
                    {`claude mcp add --transport http admin-app \\\n  ${mcpEndpoint} \\\n  --header "Authorization: Bearer ${createdKey.prefix}..."`}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </Alert>
      )}

      <Panel title="Scoped Admin API Keys">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <p className="max-w-2xl text-[13px] text-(--fr-text-muted)">
            Authenticate scripts, CI workflows, and AI agents against{" "}
            <code className="font-mono text-[12px]">/api/admin/*</code> and{" "}
            <code className="font-mono text-[12px]">/api/mcp</code> with
            least-privilege domain scopes, IP allowlists, and per-key rate
            limits. Keys can only be created or revoked from an interactive
            admin session.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <ConfirmAction
              size="sm"
              disabled={
                readOnly || activeCount === 0 || revokeAllMutation.isPending
              }
              title="Revoke all active Admin API keys?"
              description={`This emergency kill switch immediately invalidates all ${activeCount} active admin API keys across REST and MCP. Interactive browser sessions stay signed in.`}
              confirmLabel="Revoke all keys"
              onConfirm={() => revokeAllMutation.mutate()}
            >
              <ShieldAlert className="size-3.5" />
              Revoke all
            </ConfirmAction>
            <Button
              size="sm"
              disabled={readOnly}
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="size-3.5" />
              New admin key
            </Button>
          </div>
        </div>

        <DataTable
          data={keys}
          columns={columns}
          getRowId={(row) => row.id}
          ariaLabel="Admin API keys"
          searchPlaceholder="Search admin keys..."
          pageSize={10}
          emptyState={
            <div className="grid justify-items-center gap-2 py-4">
              <KeyRound className="size-5 text-(--fr-text-muted)" />
              <span>No admin API keys yet.</span>
              {!readOnly && (
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus className="size-3.5" />
                  Create your first admin key
                </Button>
              )}
            </div>
          }
        />
      </Panel>

      <CreateAdminKeyDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(created) => {
          setCreatedKey(created);
          setCreateOpen(false);
          void queryClient.invalidateQueries({
            queryKey: adminApiKeysOptions.queryKey,
          });
        }}
      />
    </div>
  );
}

function CreateAdminKeyDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (created: AdminApiKeyCreated) => void;
}) {
  const ids = {
    name: useId(),
    expiry: useId(),
    ips: useId(),
    rate: useId(),
  };
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<Set<AdminApiKeyScope>>(
    new Set(["admin:read", "mcp:invoke"]),
  );
  const [expiry, setExpiry] = useState<string>("90");
  const [allowedIpsText, setAllowedIpsText] = useState("");
  const [rateLimit, setRateLimit] = useState(
    String(adminApiKeyLimits.defaultRateLimit),
  );
  const [error, setError] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: () => {
      const allowedIps = allowedIpsText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const parsedRate = Number(rateLimit);
      return post("/api/admin/api-keys", adminApiKeyCreatedSchema, {
        name: name.trim(),
        scopes: [...scopes],
        allowedIps,
        rateLimitPerMinute: Number.isFinite(parsedRate)
          ? parsedRate
          : adminApiKeyLimits.defaultRateLimit,
        expiresInDays: expiry === "never" ? null : Number(expiry),
      });
    },
    onSuccess: (created) => {
      toast.success("Admin API key created");
      setName("");
      setAllowedIpsText("");
      setError(null);
      onCreated(created);
    },
    onError: (err) => setError(err.message),
  });

  function toggleScope(scope: AdminApiKeyScope, checked: boolean) {
    setScopes((prev) => {
      const next = new Set(prev);
      if (checked) next.add(scope);
      else next.delete(scope);
      return next;
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-[640px] overflow-y-auto">
        <div className="grid gap-1">
          <DialogTitle>New scoped Admin API key</DialogTitle>
          <DialogDescription>
            Grant only the scopes this script or agent needs. Destructive
            actions remain blocked unless you explicitly include{" "}
            <code className="font-mono text-[12px]">admin:destructive</code>.
          </DialogDescription>
        </div>
        <form
          className="mt-2 grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim()) {
              setError("Enter a name for this key");
              return;
            }
            if (scopes.size === 0) {
              setError("Pick at least one scope");
              return;
            }
            setError(null);
            createMutation.mutate();
          }}
        >
          <Field label="Key name" htmlFor={ids.name}>
            <Input
              id={ids.name}
              placeholder="e.g. Claude Code read-only analyst"
              maxLength={adminApiKeyLimits.nameMax}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>

          <div className="grid gap-1.5">
            <span className="font-[550] text-[12px] text-foreground">
              Quick presets
            </span>
            <div className="flex flex-wrap gap-1.5">
              {adminApiKeyPresets.map((preset) => (
                <Button
                  key={preset.id}
                  type="button"
                  size="sm"
                  variant="secondary"
                  title={preset.description}
                  onClick={() => setScopes(new Set(preset.scopes))}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 rounded-lg border border-border p-3">
            <span className="font-[550] text-[12px] text-foreground">
              Scopes ({scopes.size} selected)
            </span>
            {scopeGroups.map((group) => {
              const items = adminApiKeyScopes.filter(
                (s) => adminApiKeyScopeInfo[s].group === group,
              );
              if (items.length === 0) return null;
              return (
                <div key={group} className="grid gap-1.5">
                  <span className="font-medium text-[11px] uppercase tracking-wider text-(--fr-text-muted)">
                    {group}
                  </span>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {items.map((scope) => {
                      const info = adminApiKeyScopeInfo[scope];
                      const checked = scopes.has(scope);
                      const scopeId = `${ids.name}-scope-${scope}`;
                      return (
                        <label
                          key={scope}
                          htmlFor={scopeId}
                          className="flex cursor-pointer items-start gap-2 rounded-md border border-border/70 p-2 hover:bg-(--fr-input)/50"
                        >
                          <Checkbox
                            id={scopeId}
                            checked={checked}
                            onCheckedChange={(v) =>
                              toggleScope(scope, v === true)
                            }
                          />
                          <span className="grid min-w-0 gap-0.5 text-[12px]">
                            <span className="flex items-center gap-1.5 font-[550] text-foreground">
                              <span>{info.label}</span>
                              <Badge variant={scopeVariant(scope)}>
                                {info.risk}
                              </Badge>
                            </span>
                            <span className="text-[11px] text-(--fr-text-muted)">
                              {info.description}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Expiration" htmlFor={ids.expiry}>
              <Select value={expiry} onValueChange={setExpiry}>
                <SelectTrigger id={ids.expiry} className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {expiryOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field
              label="Rate limit (requests / minute)"
              htmlFor={ids.rate}
              hint={`${adminApiKeyLimits.minRateLimit}–${adminApiKeyLimits.maxRateLimit}`}
            >
              <Input
                id={ids.rate}
                type="number"
                min={adminApiKeyLimits.minRateLimit}
                max={adminApiKeyLimits.maxRateLimit}
                value={rateLimit}
                onChange={(e) => setRateLimit(e.target.value)}
              />
            </Field>
          </div>

          <Field
            label="IP allowlist (optional)"
            htmlFor={ids.ips}
            hint="Leave blank to allow any IP, or enter IPv4/IPv6 addresses or CIDRs separated by commas or new lines (e.g. 203.0.113.10, 10.0.0.0/24)."
          >
            <Textarea
              id={ids.ips}
              rows={2}
              placeholder="203.0.113.10&#10;198.51.100.0/24"
              value={allowedIpsText}
              onChange={(e) => setAllowedIpsText(e.target.value)}
            />
          </Field>

          {error && (
            <Alert tone="danger" title="Could not create key">
              {error}
            </Alert>
          )}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Creating..." : "Create admin key"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
