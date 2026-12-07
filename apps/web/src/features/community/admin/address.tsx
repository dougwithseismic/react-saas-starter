/*
 * Admin → Site settings → Community (PRD 102, part A1): the community's
 * address, /community until changed. Every space and thread moves with it.
 */
import { communitySettingsSchema, defaultCommunityPath } from "@repo/contracts";
import { Button, Field, PrefixedInput, SettingsCard, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { useReadOnly } from "../../store/admin/shared";
import { adminCommunity, adminCommunityOptions } from "../queries";

function AddressForm({ saved }: { saved: string }) {
  const client = useQueryClient();
  const readOnly = useReadOnly();
  const id = useId();
  const [draft, setDraft] = useState(saved.slice(1));
  const parsed = communitySettingsSchema.safeParse({ path: draft });
  const changed = parsed.success && parsed.data.path !== saved;
  const save = useMutation({
    mutationFn: (path: string) => adminCommunity.saveSettings({ path }),
    onSuccess: (next) => {
      void client.invalidateQueries({
        queryKey: adminCommunityOptions.queryKey,
      });
      setDraft(next.path.slice(1));
      toast.success(`The community is at ${next.path} now.`);
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (parsed.success && changed) save.mutate(parsed.data.path);
      }}
    >
      <Field
        find="community.path"
        label="Address"
        htmlFor={id}
        hint={`Each space is at the address plus its own, like ${parsed.success ? parsed.data.path : saved}/general. Old links to the previous address stop working.`}
        error={
          parsed.success ? null : (parsed.error.issues[0]?.message ?? null)
        }
      >
        <PrefixedInput
          id={id}
          prefix="/"
          value={draft}
          spellCheck={false}
          autoCapitalize="none"
          autoComplete="off"
          maxLength={80}
          className="max-w-72"
          disabled={readOnly}
          onChange={(event) => setDraft(event.target.value)}
        />
      </Field>
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            variant="secondary"
            disabled={!changed}
            loading={save.isPending}
          >
            Save address
          </Button>
          {saved !== defaultCommunityPath && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDraft(defaultCommunityPath.slice(1))}
            >
              Use {defaultCommunityPath}
            </Button>
          )}
        </div>
      )}
    </form>
  );
}

export function CommunityAddressCard() {
  const query = useQuery(adminCommunityOptions);
  return (
    <SettingsCard
      title="Community"
      description={
        <>
          Where members find the community. Its spaces and moderators are in{" "}
          <Link to="/admin/community" className="text-tint hover:underline">
            Admin → Community
          </Link>
          .
        </>
      }
    >
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <QueryError error={query.error} retry={() => query.refetch()} />
      ) : (
        <AddressForm
          key={query.data.settings.path}
          saved={query.data.settings.path}
        />
      )}
    </SettingsCard>
  );
}
