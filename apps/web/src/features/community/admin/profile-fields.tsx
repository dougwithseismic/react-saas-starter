/*
 * Admin → Community, PRD 124 part A: the fields members fill in on their
 * profile (a line of text, one of a list, or a link). Filled-in fields
 * show on the member's page and in the directory, where a list's answers
 * filter it; a private field shows only to admins and the member.
 */
import {
  type ProfileField,
  type ProfileFieldKind,
  profileFieldInputSchema,
  profileFieldKindLabels,
  profileFieldKinds,
  profileFieldLimits,
} from "@repo/contracts";
import {
  Badge,
  Button,
  CheckboxField,
  ConfirmAction,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useId, useState } from "react";
import { QueryError } from "../../../components/query-state";
import { ApiError } from "../../../lib/auth-client";
import { adminProfileFields, profileFieldsOptions } from "../queries";
import { linesOf } from "./join";
import { MoveButtons, swap } from "./move";

function useRefresh() {
  const client = useQueryClient();
  return () =>
    client.invalidateQueries({ queryKey: profileFieldsOptions.queryKey });
}

function FieldDialog({
  field,
  open,
  onOpenChange,
}: {
  /** The field to change, or null for a new one. */
  field: ProfileField | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const refresh = useRefresh();
  const ids = { label: useId(), kind: useId(), options: useId() };
  const [label, setLabel] = useState(field?.label ?? "");
  const [kind, setKind] = useState<ProfileFieldKind>(field?.kind ?? "text");
  const [options, setOptions] = useState(field?.options.join("\n") ?? "");
  const [hidden, setHidden] = useState(field?.private ?? false);
  const [error, setError] = useState<string | null>(null);
  const input = {
    label: label.trim(),
    kind,
    options: kind === "choice" ? linesOf(options) : [],
    private: hidden,
  };
  const save = useMutation({
    mutationFn: () => adminProfileFields.save(field?.id ?? null, input),
    onSuccess: () => {
      void refresh();
      toast.success(field ? "Saved the field" : "Added the field");
      onOpenChange(false);
    },
    onError: (failure) =>
      failure instanceof ApiError && failure.status < 500
        ? setError(failure.message)
        : toast.error(failure.message),
  });
  // What the server clears (members/profile-fields.ts): everything for a
  // new kind or a private field shown, and a list's answers taken away.
  const clears = !field
    ? null
    : field.kind !== kind
      ? "Changing the answer clears what members wrote in this field."
      : field.private && !hidden
        ? "Showing it clears what members wrote: they gave it as private, so they fill it in again."
        : kind === "choice" &&
            field.options.some((each) => !input.options.includes(each))
          ? "Members who chose an answer you've taken away lose it."
          : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = profileFieldInputSchema.safeParse(input);
            if (!parsed.success)
              return setError(
                parsed.error.issues[0]?.message ?? "Check the field",
              );
            setError(null);
            save.mutate();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>{field ? "Edit field" : "New field"}</DialogTitle>
            <DialogDescription>
              Members fill it in on their profile. It shows on their page and in
              the member directory unless it's private.
            </DialogDescription>
          </div>
          <Field label="Name" htmlFor={ids.label}>
            <Input
              id={ids.label}
              autoFocus
              maxLength={profileFieldLimits.label}
              placeholder="What I do"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          </Field>
          <Field label="Answer" htmlFor={ids.kind}>
            <Select
              value={kind}
              onValueChange={(value) => setKind(value as ProfileFieldKind)}
            >
              <SelectTrigger id={ids.kind} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {profileFieldKinds.map((each) => (
                  <SelectItem key={each} value={each}>
                    {profileFieldKindLabels[each]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {kind === "choice" && (
            <Field
              label="Answers to choose from"
              htmlFor={ids.options}
              hint={`One a line, from 2 to ${profileFieldLimits.options}. Members filter the directory by them.`}
            >
              <Textarea
                id={ids.options}
                rows={4}
                value={options}
                onChange={(event) => setOptions(event.target.value)}
              />
            </Field>
          )}
          <CheckboxField
            label="Private"
            description="Only admins and the member see it: not on their page or in the directory."
            checked={hidden}
            onCheckedChange={(checked) => setHidden(checked === true)}
          />
          {clears && <p className="text-muted-foreground">{clears}</p>}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="secondary"
              type="button"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {field ? "Save" : "Add field"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ProfileFieldsCard({ readOnly }: { readOnly: boolean }) {
  const refresh = useRefresh();
  const query = useQuery(profileFieldsOptions);
  const [editing, setEditing] = useState<ProfileField | "new" | null>(null);
  const reorder = useMutation({
    mutationFn: (ids: string[]) => adminProfileFields.reorder(ids),
    onSettled: () => void refresh(),
    onError: (failure) => toast.error(failure.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => adminProfileFields.remove(id),
    onSuccess: () => {
      void refresh();
      toast.success("Deleted the field");
    },
    onError: (failure) => toast.error(failure.message),
  });
  const fields = query.data?.fields ?? [];
  return (
    <section id="profile-fields">
      <SettingsCard
        find="community.profileFields"
        title="Profile fields"
        description="Questions members answer on their profile, such as what they do or where they're at. They show on members' pages and in the directory, where a list's answers filter it."
      >
        {query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : query.isPending ? null : fields.length === 0 ? (
          <p className="text-muted-foreground">
            No fields yet. Profiles show a name, photo, bio, location and links.
          </p>
        ) : (
          <ul className="grid divide-y divide-(--fr-panel-divider)">
            {fields.map((field, index) => (
              <li
                key={field.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
              >
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-[550] text-foreground">
                      {field.label}
                    </span>
                    <Badge variant="neutral">
                      {profileFieldKindLabels[field.kind]}
                    </Badge>
                    {field.private && <Badge variant="neutral">Private</Badge>}
                  </span>
                  {field.kind === "choice" && (
                    <span className="text-(--fr-text-muted)">
                      {field.options.join(" · ")}
                    </span>
                  )}
                </span>
                {!readOnly && (
                  <span className="flex items-center gap-0.5">
                    <MoveButtons
                      label={field.label}
                      index={index}
                      count={fields.length}
                      disabled={reorder.isPending}
                      onMove={(by) =>
                        reorder.mutate(
                          swap(fields, index, by).map((each) => each.id),
                        )
                      }
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditing(field)}
                    >
                      Edit
                    </Button>
                    <ConfirmAction
                      size="sm"
                      title={`Delete "${field.label}"?`}
                      description="Every member's answer to it is deleted too."
                      confirmLabel="Delete field"
                      disabled={remove.isPending}
                      onConfirm={() => remove.mutate(field.id)}
                    >
                      Delete
                    </ConfirmAction>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {!readOnly && fields.length < profileFieldLimits.fields && (
          <Button
            type="button"
            variant="secondary"
            className="justify-self-start"
            disabled={query.isPending}
            onClick={() => setEditing("new")}
          >
            <Plus aria-hidden /> Add a field
          </Button>
        )}
      </SettingsCard>
      {editing && (
        <FieldDialog
          field={editing === "new" ? null : editing}
          open
          onOpenChange={(open) => !open && setEditing(null)}
        />
      )}
    </section>
  );
}
