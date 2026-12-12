/*
 * Organisation API keys panel (PRD 164): lets owners and admins create scoped
 * Bearer API keys (`org_live_...` / `org_test_...`), copy the plaintext token
 * once on creation, inspect keys in a DataTable, and revoke keys.
 */
import {
  type OrgApiKey,
  type OrgApiKeyCreated,
  type OrgApiKeyScope,
  orgApiKeyCreatedSchema,
  orgApiKeyCreateSchema,
  orgApiKeyLimits,
  orgApiKeyRevokeSchema,
  orgApiKeyScopeInfo,
  orgApiKeyScopes,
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
  toast,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus, Trash2 } from "lucide-react";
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
  { value: "", label: "Never expires" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "180", label: "180 days" },
  { value: "365", label: "1 year" },
] as const;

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
        cell: ({ getValue }) => (
          <div className="flex flex-wrap gap-1">
            {getValue().map((scope) => (
              <Badge key={scope} variant="neutral">
                {scope}
              </Badge>
            ))}
          </div>
        ),
      }),
      columnHelper.accessor("lastUsedAt", {
        header: "Last used",
        cell: ({ getValue }) => {
          const value = getValue();
          return (
            <span className="whitespace-nowrap text-muted-foreground">
              {value ? relativeTime(value) : "Never"}
            </span>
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
          Create scoped Bearer tokens for calling <code>/api/app/*</code>{" "}
          endpoints on behalf of this organisation.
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
            backend services against <code>/api/app/*</code>.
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
              row.scopes.some((s) => s.includes(needle))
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
        <DialogContent>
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
                  value={`curl -H "Authorization: Bearer ${createdKey.token}" ${window.location.origin}/api/app/hello`}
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
  const expiryId = useId();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<OrgApiKeyScope[]>(["read"]);
  const [expiry, setExpiry] = useState("");
  const [errors, setErrors] = useState<{ name?: string; scopes?: string }>({});

  const createMutation = useMutation({
    mutationFn: (input: {
      name: string;
      scopes: OrgApiKeyScope[];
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

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const expiresInDays = expiry ? Number(expiry) : null;
    const parsed = orgApiKeyCreateSchema.safeParse({
      name,
      scopes,
      expiresInDays,
    });
    if (!parsed.success) {
      const next: typeof errors = {};
      for (const issue of parsed.error.issues)
        next[issue.path[0] === "scopes" ? "scopes" : "name"] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    createMutation.mutate({
      name: parsed.data.name,
      scopes: parsed.data.scopes,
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
        Keys authenticate programmatic requests to <code>/api/app/*</code> for
        this organisation.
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
      <fieldset className="grid gap-2">
        <legend className="mb-1 font-[550] text-foreground">Scopes</legend>
        {orgApiKeyScopes.map((scope) => (
          <CheckboxField
            key={scope}
            label={orgApiKeyScopeInfo[scope].label}
            description={orgApiKeyScopeInfo[scope].description}
            checked={scopes.includes(scope)}
            onCheckedChange={(checked) => {
              setScopes(
                checked === true
                  ? [...scopes, scope]
                  : scopes.filter((entry) => entry !== scope),
              );
              if (errors.scopes) setErrors({ ...errors, scopes: undefined });
            }}
          />
        ))}
        {errors.scopes && (
          <p role="alert" className="text-[13px] text-destructive">
            {errors.scopes}
          </p>
        )}
      </fieldset>
      <Field
        label="Expiration"
        htmlFor={expiryId}
        hint="Optional. Expired keys automatically stop working."
      >
        <select
          id={expiryId}
          value={expiry}
          onChange={(event) => setExpiry(event.target.value)}
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-[13px] text-foreground"
        >
          {expiryChoices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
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
