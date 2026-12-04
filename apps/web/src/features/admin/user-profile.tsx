/*
 * A member's profile in Admin → Users (PRD 101, part A2): what it shows,
 * and for admins a way to change what breaks the rules, take the photo off
 * or reset it. Every change is audited. A read-only account (the demo)
 * sees the handle, names and who sees it, never the bio, location, links
 * or photo. The owner's profile fields (PRD 124) show too, the demo's with
 * the answers hidden.
 */
import {
  type AdminProfile,
  type AdminProfileInput,
  adminProfileInputSchema,
  adminProfileSchema,
  type ProfileVisibility,
  profileLimits,
  profilePath,
  profileProblem,
  profileVisibilities,
  profileVisibilityLabels,
} from "@repo/contracts";
import {
  Alert,
  Avatar,
  Button,
  ConfirmAction,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Feedback,
  Field,
  Input,
  PanelSection,
  Segmented,
  SegmentedItem,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { formatDate } from "../billing/copy";
import { Fact } from "./list";
import { userProfileOptions, userProfilePath } from "./queries";

function EditDialog({
  path,
  profile,
  onClose,
  onSaved,
}: {
  path: string;
  profile: AdminProfile;
  onClose: () => void;
  onSaved: (profile: AdminProfile) => void;
}) {
  const [handle, setHandle] = useState(profile.handle ?? "");
  const [displayName, setDisplayName] = useState(profile.ownDisplayName);
  const [bio, setBio] = useState(profile.bio);
  const [location, setLocation] = useState(profile.location);
  const [links, setLinks] = useState(profile.links);
  const [visibility, setVisibility] = useState<ProfileVisibility>(
    profile.visibility,
  );
  const [invalid, setInvalid] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (input: AdminProfileInput) =>
      post(path, adminProfileSchema, input, "PATCH"),
    onSuccess: (saved) => {
      toast.success("Profile changed");
      onSaved(saved);
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    // Only what changed, so the audit log names just that.
    const changed: Record<string, unknown> = {};
    if (handle.trim() !== profile.handle) changed.handle = handle;
    if (displayName !== profile.ownDisplayName)
      changed.displayName = displayName;
    if (bio !== profile.bio) changed.bio = bio;
    if (location !== profile.location) changed.location = location;
    if (links.length !== profile.links.length) changed.links = links;
    if (visibility !== profile.visibility) changed.visibility = visibility;
    if (Object.keys(changed).length === 0) return onClose();
    const parsed = adminProfileInputSchema.safeParse(changed);
    if (!parsed.success) {
      setInvalid(profileProblem(parsed.error));
      return;
    }
    save.mutate(parsed.data);
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogTitle>Change {profile.accountName}'s profile</DialogTitle>
          <DialogDescription>
            For a profile that breaks the rules. A new handle doesn't keep the
            old address working or stop the member changing it. Recorded in the
            audit log.
          </DialogDescription>
          <Field label="Display name" optional>
            <Input
              value={displayName}
              maxLength={profileLimits.displayName}
              placeholder={profile.accountName}
              onChange={(event) => setDisplayName(event.target.value)}
            />
          </Field>
          <Field label="Handle">
            <Input
              value={handle}
              maxLength={profileLimits.handleMax}
              autoCapitalize="none"
              spellCheck={false}
              onChange={(event) => setHandle(event.target.value)}
            />
          </Field>
          <Field label="Bio" optional>
            <Textarea
              value={bio}
              maxLength={profileLimits.bio}
              rows={3}
              onChange={(event) => setBio(event.target.value)}
            />
          </Field>
          <Field label="Location" optional>
            <Input
              value={location}
              maxLength={profileLimits.location}
              onChange={(event) => setLocation(event.target.value)}
            />
          </Field>
          {links.length > 0 && (
            <Field label="Links" hint="Take off a link that breaks the rules.">
              <ul className="grid gap-1.5">
                {links.map((link) => (
                  <li
                    key={link.url}
                    className="flex min-w-0 items-center gap-2 text-foreground"
                  >
                    <span className="min-w-0 flex-1 truncate" title={link.url}>
                      {link.label ? `${link.label}: ${link.url}` : link.url}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Take off ${link.url}`}
                      onClick={() =>
                        setLinks((rows) =>
                          rows.filter((row) => row.url !== link.url),
                        )
                      }
                    >
                      <X />
                    </Button>
                  </li>
                ))}
              </ul>
            </Field>
          )}
          <Field label="Who sees it">
            <Segmented
              type="single"
              aria-label="Who sees it"
              value={visibility}
              onValueChange={(value) => {
                if (value) setVisibility(value as ProfileVisibility);
              }}
            >
              {profileVisibilities.map((choice) => (
                <SegmentedItem key={choice} value={choice}>
                  {profileVisibilityLabels[choice]}
                </SegmentedItem>
              ))}
            </Segmented>
          </Field>
          {(invalid || save.error) && (
            <Alert tone="danger">{invalid ?? save.error?.message}</Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The Profile section of a user's inspector. */
export function UserProfileSection({
  userId,
  canEdit,
}: {
  userId: string;
  canEdit: boolean;
}) {
  const queryClient = useQueryClient();
  const options = userProfileOptions(userId);
  const query = useQuery(options);
  const [editing, setEditing] = useState(false);
  const saved = (profile: AdminProfile) => {
    queryClient.setQueryData(options.queryKey, profile);
    setEditing(false);
  };
  const path = userProfilePath(userId);
  const removePhoto = useMutation({
    mutationFn: () =>
      post(path, adminProfileSchema, { removeAvatar: true }, "PATCH"),
    onSuccess: (profile) => {
      toast.success("Photo taken off");
      saved(profile);
    },
  });
  const reset = useMutation({
    mutationFn: () => post(`${path}/reset`, adminProfileSchema),
    onSuccess: (profile) => {
      toast.success("Profile reset");
      saved(profile);
    },
  });
  const profile = query.data;
  return (
    <PanelSection title="Profile">
      {query.isError ? (
        <QueryError error={query.error} retry={() => query.refetch()} />
      ) : !profile ? (
        <p className="pl-2.5 text-muted-foreground">Loading…</p>
      ) : !profile.saved || !profile.handle ? (
        <p className="pl-2.5 text-muted-foreground">No profile yet.</p>
      ) : (
        <>
          <Fact label="Handle">
            {profile.masked ? (
              // Masked to its first letter: no page to open.
              `@${profile.handle}`
            ) : (
              <a
                href={profilePath(profile.handle)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:underline"
              >
                @{profile.handle}
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            )}
          </Fact>
          <Fact label="Name">
            {profile.ownDisplayName || `${profile.accountName} (account name)`}
          </Fact>
          <Fact label="Who sees it">
            {profileVisibilityLabels[profile.visibility]}
          </Fact>
          {profile.masked ? (
            <p className="pl-2.5 text-muted-foreground">
              Read-only accounts see a real member's profile masked: the names
              by their initials, and not the bio, location, links or photo.
            </p>
          ) : (
            <>
              <Fact label="Photo">
                {profile.avatar ? (
                  <Avatar
                    name={profile.ownDisplayName || profile.accountName}
                    src={profile.avatar}
                    size="lg"
                  />
                ) : (
                  "None"
                )}
              </Fact>
              <Fact label="Bio">
                <span title={profile.bio}>{profile.bio || "—"}</span>
              </Fact>
              <Fact label="Location">{profile.location || "—"}</Fact>
              <Fact label="Links">
                {profile.links.length === 0
                  ? "—"
                  : profile.links
                      .map((link) => link.label || link.url)
                      .join(", ")}
              </Fact>
            </>
          )}
          {profile.fields.map((field) => (
            <Fact
              key={field.id}
              label={field.private ? `${field.label} (private)` : field.label}
            >
              <span title={field.value}>{field.value}</span>
            </Fact>
          ))}
          <Fact label="Handle set">
            {profile.handleChangedAt
              ? formatDate(profile.handleChangedAt)
              : "Never changed"}
          </Fact>
          <Fact label="Updated">
            {profile.updatedAt ? formatDate(profile.updatedAt) : "—"}
          </Fact>
          {canEdit && !profile.masked && (
            <div className="flex flex-wrap gap-2 pt-1.5 pl-2.5">
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Change…
              </Button>
              {profile.avatar && (
                <ConfirmAction
                  title="Take the photo off?"
                  description="The photo is deleted. The member can add another."
                  confirmLabel="Take it off"
                  disabled={removePhoto.isPending}
                  onConfirm={() => removePhoto.mutate()}
                >
                  Take photo off
                </ConfirmAction>
              )}
              <ConfirmAction
                title="Reset this profile?"
                description="The display name, bio, location, links and photo are cleared, and the member gets a new member-… handle. Their old addresses stop working. Who sees it stays as it is."
                confirmLabel="Reset profile"
                disabled={reset.isPending}
                onConfirm={() => reset.mutate()}
              >
                Reset…
              </ConfirmAction>
            </div>
          )}
          <Feedback
            error={removePhoto.error?.message ?? reset.error?.message}
          />
          {editing && (
            <EditDialog
              path={path}
              profile={profile}
              onClose={() => setEditing(false)}
              onSaved={saved}
            />
          )}
        </>
      )}
    </PanelSection>
  );
}
