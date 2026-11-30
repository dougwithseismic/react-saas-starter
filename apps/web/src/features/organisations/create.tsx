import {
  Avatar,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Input,
  PrefixedInput,
  Spinner,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CircleAlert } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { analytics } from "../../lib/analytics";
import { authClient, unwrap } from "../../lib/auth-client";

/** "Acme, Inc." → "acme-inc", "Dana's team" → "danas-team". */
export function slugify(name: string) {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function useDebounced<T>(value: T, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

type Created = { id: string; name: string; slug: string };

/**
 * Name first, address second: the slug follows the name until someone edits
 * it, and says whether it's free before they submit.
 */
export function CreateOrganisationForm({
  onCreated,
  submitLabel = "Create organisation",
  size = "default",
  footer,
  defaultName = "",
}: {
  onCreated: (organisation: Created) => void | Promise<void>;
  submitLabel?: string;
  size?: "default" | "lg";
  footer?: ReactNode;
  defaultName?: string;
}) {
  const client = useQueryClient();
  const nameId = useId();
  const slugId = useId();
  const [name, setName] = useState(defaultName);
  const [slug, setSlug] = useState(slugify(defaultName));
  const [slugEdited, setSlugEdited] = useState(false);
  const checked = useDebounced(slug);
  const validSlug = slugPattern.test(slug);
  const availability = useQuery({
    queryKey: ["organisation-slug", checked],
    queryFn: async () => {
      const result = await authClient.organization.checkSlug({ slug: checked });
      return !result.error;
    },
    enabled: slugPattern.test(checked),
    staleTime: 30_000,
    retry: false,
  });
  const create = useMutation({
    mutationFn: async () =>
      unwrap(
        await authClient.organization.create({
          name: name.trim(),
          slug,
          keepCurrentActiveOrganization: false,
        }),
      ),
    onSuccess: async (created) => {
      analytics.track("organisation_created");
      await client.invalidateQueries();
      if (created) await onCreated(created);
    },
  });
  const taken = checked === slug && availability.data === false;
  const checking = validSlug && (checked !== slug || availability.isFetching);
  const origin = window.location.host;
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim() || !validSlug || taken) return;
        create.mutate();
      }}
    >
      <Field label="Organisation name" htmlFor={nameId}>
        <div className="flex items-center gap-2.5">
          <Avatar
            name={name.trim() || "?"}
            shape="square"
            size={size === "lg" ? "lg" : "md"}
          />
          <Input
            id={nameId}
            inputSize={size}
            value={name}
            required
            maxLength={100}
            autoComplete="organization"
            placeholder="Acme Inc."
            autoFocus
            onChange={(event) => {
              setName(event.target.value);
              if (!slugEdited) setSlug(slugify(event.target.value));
            }}
          />
        </div>
      </Field>
      <Field
        label="Address"
        htmlFor={slugId}
        error={
          slug && !validSlug
            ? "Use lowercase letters, numbers and single dashes."
            : taken
              ? "That address is taken. Try another."
              : null
        }
        hint="Lowercase letters, numbers and dashes. You can change it later."
      >
        <PrefixedInput
          id={slugId}
          inputSize={size}
          value={slug}
          required
          spellCheck={false}
          autoCapitalize="none"
          aria-invalid={(slug && !validSlug) || taken || undefined}
          prefix={`${origin}/`}
          trailing={
            !slug ? null : checking ? (
              <Spinner />
            ) : taken || !validSlug ? (
              <CircleAlert className="size-3.5 text-destructive" />
            ) : availability.data ? (
              <Check className="size-3.5 text-success" />
            ) : null
          }
          onChange={(event) => {
            setSlugEdited(true);
            setSlug(event.target.value.toLowerCase().replace(/\s+/g, "-"));
          }}
        />
      </Field>
      {create.error && (
        <p className="text-destructive" role="alert">
          {create.error.message}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {footer}
        <Button
          type="submit"
          size={size}
          className="ml-auto"
          block={size === "lg"}
          loading={create.isPending}
          disabled={!name.trim() || !validSlug || taken}
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function CreateOrganisationDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (organisation: Created) => void | Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(440px,calc(100%-32px))]">
        <div className="grid gap-1">
          <DialogTitle>Create an organisation</DialogTitle>
          <DialogDescription>
            Organisations hold your team, billing and data. You can invite
            people next.
          </DialogDescription>
        </div>
        <CreateOrganisationForm
          onCreated={async (created) => {
            onOpenChange(false);
            await onCreated(created);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
