/*
 * Admin → Community (PRD 102, part A1): the spaces members read and post
 * in, the groups that order them, and the moderators of one space or of
 * every space. Part A2 adds slow mode per space, how moderation runs,
 * agents' drafts and bans (./moderation); part B adds events (./events).
 * PRD 124 adds questions before joining the community or a space
 * (./join) and the fields members fill in on their profiles
 * (./profile-fields). Who can read a space uses the paywall's rules (any account,
 * any paid plan, chosen plans, a feature) or a course's enrolments. The
 * community's address lives in Site settings → Community.
 */
import {
  type AccessRule,
  type AccessRuleKind,
  type AdminCommunity,
  type AdminSpace,
  accessRuleKindLabels,
  accessRuleOf,
  communityLimits,
  type JoinSettings,
  joinOff,
  type SpaceAccess,
  type SpaceType,
  siteExportPaths,
  slowModeChoices,
  slowModeLabel,
  spaceTypeHints,
  spaceTypeLabels,
  spaceTypes,
  unlockLevels,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  PrefixedInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  SettingsPage,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Download, MessagesSquare, Plus } from "lucide-react";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { ApiError } from "../../../lib/auth-client";
import { ExportLink } from "../../admin/export-link";
import { slugify } from "../../admin/pages";
import { RuleFields } from "../../paywalls/access";
import { useReadOnly } from "../../store/admin/shared";
import { adminCommunity, adminCommunityOptions } from "../queries";
import { EventsCard } from "./events";
import { JoiningCard, JoinSettingsFields, joinProblem } from "./join";
import { LevelsCard, PointsCard } from "./levels";
import { BansCard, DraftsCard, ModerationCard } from "./moderation";
import { MoveButtons, swap } from "./move";
import { ProfileFieldsCard } from "./profile-fields";

const noGroup = "__none__";
const everySpace = "__all__";

/**
 * The rule kinds a space can use: everyone here is signed in already, and
 * a community level (part C) is the community's own.
 */
const spaceRuleKinds = [
  "signedIn",
  "paid",
  "plans",
  "feature",
  "products",
  "level",
] as const;
type SpaceRuleKind = (typeof spaceRuleKinds)[number];

const ruleKindOf = (access: SpaceAccess | null): SpaceRuleKind => {
  if (!access || "course" in access || "email" in access) return "signedIn";
  if ("level" in access) return "level";
  if ("paid" in access) return "paid";
  if ("plans" in access) return "plans";
  if ("feature" in access) return "feature";
  if ("products" in access) return "products";
  return "signedIn";
};
/** A level a new level rule starts at. */
const firstUnlockLevel = 3;

function useRefresh() {
  const client = useQueryClient();
  return () =>
    client.invalidateQueries({ queryKey: adminCommunityOptions.queryKey });
}

/* A space --------------------------------------------------------------- */

function SpaceDialog({
  data,
  space,
  open,
  onOpenChange,
}: {
  data: AdminCommunity;
  /** The space to change, or null for a new one. */
  space: AdminSpace | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const refresh = useRefresh();
  const ids = {
    name: useId(),
    slug: useId(),
    emoji: useId(),
    description: useId(),
    type: useId(),
    access: useId(),
    course: useId(),
    level: useId(),
    group: useId(),
    slow: useId(),
  };
  const [name, setName] = useState(space?.name ?? "");
  const [slug, setSlug] = useState(space?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(!!space);
  const [emoji, setEmoji] = useState(space?.emoji ?? "");
  const [description, setDescription] = useState(space?.description ?? "");
  const [type, setType] = useState<SpaceType>(space?.type ?? "discussion");
  const [kind, setKind] = useState<SpaceRuleKind>(() =>
    ruleKindOf(space?.access ?? null),
  );
  const [rule, setRule] = useState<AccessRule>(() => {
    const access = space?.access;
    return access &&
      !("course" in access) &&
      !("email" in access) &&
      !("level" in access)
      ? access
      : { signedIn: true };
  });
  const [level, setLevel] = useState(() =>
    space?.access && "level" in space.access
      ? space.access.level
      : firstUnlockLevel,
  );
  const [course, setCourse] = useState(
    space?.access && "course" in space.access
      ? space.access.course
      : (data.courses[0]?.id ?? ""),
  );
  const [groupId, setGroupId] = useState<string | null>(space?.groupId ?? null);
  const [slowMode, setSlowMode] = useState(space?.slowModeSeconds ?? 0);
  const [join, setJoin] = useState<JoinSettings>(space?.join ?? joinOff);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () =>
      adminCommunity.saveSpace(space?.id ?? null, {
        name: name.trim(),
        slug: slug.trim(),
        emoji: emoji.trim(),
        description: description.trim(),
        type,
        access:
          type === "course" ? { course } : kind === "level" ? { level } : rule,
        groupId,
        slowModeSeconds: slowMode,
        join,
      }),
    onSuccess: () => {
      void refresh();
      toast.success(space ? "Saved the space" : "Added the space");
      onOpenChange(false);
    },
    onError: (failure) =>
      failure instanceof ApiError && failure.status < 500
        ? setError(failure.message)
        : toast.error(failure.message),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim()) return setError("Name the space");
            if (!slug.trim()) return setError("Give the space an address");
            if (type === "course" && !course)
              return setError("Choose the course whose students read it");
            const problem = joinProblem(join);
            if (problem) return setError(problem);
            save.mutate();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>{space ? "Edit space" : "New space"}</DialogTitle>
            <DialogDescription>
              A place for one kind of conversation. Members see it in the
              community's list, and only those it opens for can read it.
            </DialogDescription>
          </div>
          <div className="grid grid-cols-[1fr_88px] gap-3">
            <Field label="Name" htmlFor={ids.name}>
              <Input
                id={ids.name}
                autoFocus
                maxLength={communityLimits.spaceName}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (!slugEdited) setSlug(slugify(event.target.value));
                  setError(null);
                }}
              />
            </Field>
            <Field label="Emoji" htmlFor={ids.emoji} optional>
              <Input
                id={ids.emoji}
                maxLength={communityLimits.emoji}
                value={emoji}
                placeholder="💬"
                onChange={(event) => setEmoji(event.target.value)}
              />
            </Field>
          </div>
          <Field label="Address" htmlFor={ids.slug}>
            <PrefixedInput
              id={ids.slug}
              prefix={`${data.settings.path}/`}
              maxLength={60}
              value={slug}
              spellCheck={false}
              onChange={(event) => {
                setSlug(event.target.value.toLowerCase());
                setSlugEdited(true);
                setError(null);
              }}
              onBlur={() => setSlug(slugify(slug))}
            />
          </Field>
          <Field label="Description" htmlFor={ids.description} optional>
            <Textarea
              id={ids.description}
              rows={2}
              maxLength={communityLimits.spaceDescription}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
          <Field label="Kind" htmlFor={ids.type} hint={spaceTypeHints[type]}>
            <Select
              value={type}
              onValueChange={(value) => {
                setType(value as SpaceType);
                setError(null);
              }}
            >
              <SelectTrigger id={ids.type} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {spaceTypes.map((each) => (
                  <SelectItem
                    key={each}
                    value={each}
                    disabled={each === "course" && data.courses.length === 0}
                  >
                    {spaceTypeLabels[each]}
                    {each === "course" && data.courses.length === 0
                      ? " (add a course first)"
                      : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {type === "course" ? (
            <Field label="Course" htmlFor={ids.course}>
              <Select value={course || undefined} onValueChange={setCourse}>
                <SelectTrigger id={ids.course} className="w-full min-w-0">
                  <SelectValue placeholder="Pick a course" />
                </SelectTrigger>
                <SelectContent>
                  {data.courses.map((each) => (
                    <SelectItem key={each.id} value={each.id}>
                      {each.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : (
            <div className="grid gap-2">
              <Field label="Who can read it" htmlFor={ids.access}>
                <Select
                  value={kind}
                  onValueChange={(value) => {
                    const next = value as SpaceRuleKind;
                    setKind(next);
                    if (next !== "level")
                      setRule(accessRuleOf(next as AccessRuleKind, rule));
                  }}
                >
                  <SelectTrigger id={ids.access} className="w-full min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {spaceRuleKinds.map((each) => (
                      <SelectItem key={each} value={each}>
                        {each === "signedIn"
                          ? "Every member"
                          : each === "level"
                            ? "Members at a level"
                            : accessRuleKindLabels[each]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {kind === "level" ? (
                <Field
                  label="Level"
                  htmlFor={ids.level}
                  hint="Members reach it by earning points. Admins and the space's moderators always read it."
                >
                  <Select
                    value={String(level)}
                    onValueChange={(value) => setLevel(Number(value))}
                  >
                    <SelectTrigger id={ids.level} className="w-full min-w-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {unlockLevels.map((each) => (
                        <SelectItem key={each} value={String(each)}>
                          Level {each} and above
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              ) : (
                <RuleFields rule={rule} onChange={setRule} />
              )}
            </div>
          )}
          <Field label="Group" htmlFor={ids.group}>
            <Select
              value={groupId ?? noGroup}
              onValueChange={(value) =>
                setGroupId(value === noGroup ? null : value)
              }
            >
              <SelectTrigger id={ids.group} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={noGroup}>No group</SelectItem>
                {data.groups.map((group) => (
                  <SelectItem key={group.id} value={group.id}>
                    {group.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field
            label="Slow mode"
            htmlFor={ids.slow}
            hint="How long a member waits between posts and replies here. Moderators and admins aren't slowed."
          >
            <Select
              value={String(slowMode)}
              onValueChange={(value) => setSlowMode(Number(value))}
            >
              <SelectTrigger id={ids.slow} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {slowModeChoices.map((seconds) => (
                  <SelectItem key={seconds} value={String(seconds)}>
                    {slowModeLabel(seconds)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <JoinSettingsFields
            join={join}
            onChange={setJoin}
            label="Approve members first"
            hint="Members it opens for answer these questions and wait for its moderators to let them in. Everyone who's taken part already is let in."
          />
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
              {space ? "Save" : "Add space"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* A group ---------------------------------------------------------------- */

function GroupDialog({
  group,
  open,
  onOpenChange,
}: {
  group: { id: string; name: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const refresh = useRefresh();
  const id = useId();
  const [name, setName] = useState(group?.name ?? "");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => adminCommunity.saveGroup(group?.id ?? null, name.trim()),
    onSuccess: () => {
      void refresh();
      onOpenChange(false);
    },
    onError: (failure) =>
      failure instanceof ApiError && failure.status < 500
        ? setError(failure.message)
        : toast.error(failure.message),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim()) return setError("Name the group");
            save.mutate();
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>{group ? "Rename group" : "New group"}</DialogTitle>
            <DialogDescription>
              Groups gather spaces under a heading in the community's list.
            </DialogDescription>
          </div>
          <Field label="Name" htmlFor={id} error={error}>
            <Input
              id={id}
              autoFocus
              maxLength={communityLimits.groupName}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <DialogFooter>
            <Button
              variant="secondary"
              type="button"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {group ? "Save" : "Add group"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* The spaces, grouped and in order ---------------------------------------- */

type Section = {
  group: AdminCommunity["groups"][number] | null;
  spaces: AdminSpace[];
};

function sectionsOf(data: AdminCommunity): Section[] {
  return [
    { group: null, spaces: data.spaces.filter((space) => !space.groupId) },
    ...data.groups.map((group) => ({
      group,
      spaces: data.spaces.filter((space) => space.groupId === group.id),
    })),
  ];
}

/** The order on screen, as the layout the server stores. */
const layoutOf = (sections: Section[]) => ({
  groups: sections.flatMap((section) =>
    section.group ? [section.group.id] : [],
  ),
  spaces: sections.flatMap((section) =>
    section.spaces.map((space) => ({
      id: space.id,
      groupId: section.group?.id ?? null,
    })),
  ),
});

function SpacesCard({
  data,
  readOnly,
}: {
  data: AdminCommunity;
  readOnly: boolean;
}) {
  const refresh = useRefresh();
  const [editing, setEditing] = useState<AdminSpace | "new" | null>(null);
  const [grouping, setGrouping] = useState<
    { id: string; name: string } | "new" | null
  >(null);
  const sections = sectionsOf(data);
  const layout = useMutation({
    mutationFn: (next: Section[]) => adminCommunity.saveLayout(layoutOf(next)),
    onSettled: () => void refresh(),
    onError: (failure) => toast.error(failure.message),
  });
  const removeSpace = useMutation({
    mutationFn: (space: AdminSpace) => adminCommunity.deleteSpace(space.id),
    onSuccess: () => {
      void refresh();
      toast.success("Deleted the space");
    },
    onError: (failure) => toast.error(failure.message),
  });
  const removeGroup = useMutation({
    mutationFn: (id: string) => adminCommunity.deleteGroup(id),
    onSuccess: () => void refresh(),
    onError: (failure) => toast.error(failure.message),
  });
  const grouped = sections.filter((section) => section.group);
  return (
    <SettingsCard
      find="community.spaces"
      title="Spaces"
      description="In the order members see them. A space with posts can't be deleted; move its posts first."
    >
      {data.spaces.length === 0 && data.groups.length === 0 ? (
        <div className="grid justify-items-start gap-2 py-2">
          <p className="text-muted-foreground leading-[1.6]">
            No spaces yet. Add one for general discussion, a chat to talk live,
            one for your announcements, or one for a course's students.
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {sections.map((section, sectionIndex) =>
            !section.group && section.spaces.length === 0 ? null : (
              <div key={section.group?.id ?? "none"} className="grid gap-1">
                <div className="flex items-center gap-1">
                  <h3 className="flex-1 font-[550] text-(--fr-text-muted) text-[11px] uppercase tracking-wide">
                    {section.group?.name ?? "Not in a group"}
                  </h3>
                  {section.group && !readOnly && (
                    <>
                      <MoveButtons
                        label={section.group.name}
                        index={sectionIndex - 1}
                        count={grouped.length}
                        disabled={layout.isPending}
                        onMove={(by) => {
                          const groups = swap(grouped, sectionIndex - 1, by);
                          layout.mutate([sections[0] as Section, ...groups]);
                        }}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          section.group && setGrouping(section.group)
                        }
                      >
                        Rename
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={removeGroup.isPending}
                        onClick={() =>
                          section.group && removeGroup.mutate(section.group.id)
                        }
                      >
                        Delete
                      </Button>
                    </>
                  )}
                </div>
                {section.spaces.length === 0 ? (
                  <p className="text-(--fr-text-muted)">
                    No spaces in this group. Choose it in a space's settings.
                  </p>
                ) : (
                  <ul className="grid divide-y divide-(--fr-panel-divider)">
                    {section.spaces.map((space, index) => (
                      <li
                        key={space.id}
                        className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
                      >
                        <span aria-hidden className="w-5 text-center">
                          {space.emoji || "#"}
                        </span>
                        <span className="grid min-w-0 flex-1 gap-0.5">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="font-[550] text-foreground">
                              {space.name}
                            </span>
                            <Badge variant="neutral">
                              {spaceTypeLabels[space.type]}
                            </Badge>
                            {space.join.on && (
                              <Badge variant="neutral">Approval first</Badge>
                            )}
                            {space.slowModeSeconds > 0 && (
                              <Badge variant="neutral">
                                Slow mode:{" "}
                                {slowModeLabel(space.slowModeSeconds)}
                              </Badge>
                            )}
                          </span>
                          <span className="text-(--fr-text-muted)">
                            {data.settings.path}/{space.slug} ·{" "}
                            {space.accessSentence} ·{" "}
                            {space.posts === 1
                              ? "1 post"
                              : `${space.posts} posts`}
                          </span>
                        </span>
                        {!readOnly && (
                          <span className="flex items-center gap-0.5">
                            <MoveButtons
                              label={space.name}
                              index={index}
                              count={section.spaces.length}
                              disabled={layout.isPending}
                              onMove={(by) =>
                                layout.mutate(
                                  sections.map((each) =>
                                    each === section
                                      ? {
                                          ...each,
                                          spaces: swap(each.spaces, index, by),
                                        }
                                      : each,
                                  ),
                                )
                              }
                            />
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setEditing(space)}
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={
                                space.posts > 0 || removeSpace.isPending
                              }
                              title={
                                space.posts > 0
                                  ? "Move or delete its posts first"
                                  : undefined
                              }
                              onClick={() => removeSpace.mutate(space)}
                            >
                              Delete
                            </Button>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ),
          )}
        </div>
      )}
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            disabled={data.spaces.length >= communityLimits.spaces}
            onClick={() => setEditing("new")}
          >
            <Plus />
            New space
          </Button>
          <Button
            variant="ghost"
            disabled={data.groups.length >= communityLimits.groups}
            onClick={() => setGrouping("new")}
          >
            New group
          </Button>
        </div>
      )}
      {editing && (
        <SpaceDialog
          key={editing === "new" ? "new" : editing.id}
          data={data}
          space={editing === "new" ? null : editing}
          open
          onOpenChange={(open) => !open && setEditing(null)}
        />
      )}
      {grouping && (
        <GroupDialog
          key={grouping === "new" ? "new" : grouping.id}
          group={grouping === "new" ? null : grouping}
          open
          onOpenChange={(open) => !open && setGrouping(null)}
        />
      )}
    </SettingsCard>
  );
}

/* Moderators -------------------------------------------------------------- */

function ModeratorsCard({
  data,
  readOnly,
}: {
  data: AdminCommunity;
  readOnly: boolean;
}) {
  const refresh = useRefresh();
  const ids = { email: useId(), space: useId() };
  const [email, setEmail] = useState("");
  const [spaceId, setSpaceId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const add = useMutation({
    mutationFn: () =>
      adminCommunity.addModerator(email.trim().toLowerCase(), spaceId || null),
    onSuccess: () => {
      void refresh();
      setEmail("");
      toast.success("Added the moderator");
    },
    onError: (failure) =>
      failure instanceof ApiError && failure.status < 500
        ? setError(failure.message)
        : toast.error(failure.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => adminCommunity.removeModerator(id),
    onSuccess: () => void refresh(),
    onError: (failure) => toast.error(failure.message),
  });
  const spaceName = (id: string | null) =>
    id
      ? (data.spaces.find((space) => space.id === id)?.name ??
        "A deleted space")
      : "Every space";
  return (
    <SettingsCard
      find="community.moderators"
      title="Moderators"
      description="Moderators can hide, delete, restore, pin, close and move posts in their spaces, work the reports queue and mute members there; everything they do is in the audit log. Admins can always moderate."
    >
      {data.moderators.length === 0 ? (
        <p className="text-muted-foreground">No moderators yet.</p>
      ) : (
        <ul className="grid divide-y divide-(--fr-panel-divider)">
          {data.moderators.map((moderator) => (
            <li
              key={moderator.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
            >
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-[550] text-foreground">
                  {moderator.name}
                </span>
                <span className="break-all text-(--fr-text-muted)">
                  {moderator.email}
                </span>
              </span>
              <Badge variant={moderator.spaceId ? "neutral" : "tint"}>
                {spaceName(moderator.spaceId)}
              </Badge>
              {!readOnly && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(moderator.id)}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form
          className="grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-end"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!email.trim()) return setError("Enter the account's email");
            add.mutate();
          }}
        >
          <Field label="Email" htmlFor={ids.email} error={error}>
            <Input
              id={ids.email}
              type="email"
              autoComplete="off"
              value={email}
              placeholder="name@example.com"
              onChange={(event) => {
                setEmail(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <Field label="Moderates" htmlFor={ids.space}>
            <Select
              value={spaceId || everySpace}
              onValueChange={(value) =>
                setSpaceId(value === everySpace ? "" : value)
              }
            >
              <SelectTrigger id={ids.space} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={everySpace}>Every space</SelectItem>
                {data.spaces.map((space) => (
                  <SelectItem key={space.id} value={space.id}>
                    {space.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Button type="submit" variant="secondary" loading={add.isPending}>
            Add moderator
          </Button>
        </form>
      )}
    </SettingsCard>
  );
}

/* The page ----------------------------------------------------------------- */

function PageAlert({
  data,
  readOnly,
}: {
  data: AdminCommunity;
  readOnly: boolean;
}) {
  const refresh = useRefresh();
  const add = useMutation({
    mutationFn: adminCommunity.addPage,
    onSuccess: () => {
      void refresh();
      toast.success("Added the community page");
    },
    onError: (failure) => toast.error(failure.message),
  });
  if (data.page === "published") return null;
  if (data.page === "draft")
    return (
      <Alert tone="info" title="The community page is a draft">
        Publish the Community page in Admin → Pages and members can open{" "}
        {data.settings.path}.
      </Alert>
    );
  return (
    <Alert
      tone="warning"
      title="Your site has no community page yet"
      action={
        !readOnly && (
          <Button
            size="sm"
            loading={add.isPending}
            onClick={() => add.mutate()}
          >
            Add it
          </Button>
        )
      }
    >
      The community shows through the Community page, designed once in the
      editor. Until it's there, {data.settings.path} answers “not found”.
    </Alert>
  );
}

export default function AdminCommunityPage() {
  const readOnly = useReadOnly();
  const query = useQuery(adminCommunityOptions);
  const data = query.data;
  return (
    <div className="flex-1 overflow-y-auto">
      <SettingsPage
        title="Community"
        actions={
          // Everyone who took part (PRD 134); off for the read-only demo.
          <ExportLink
            href={siteExportPaths.members}
            hint="A row per person who has posted, replied, reacted or visited, as CSV"
          >
            <Download />
            Export members
          </ExportLink>
        }
        description={
          <>
            Spaces for your members to post and reply in, and who moderates
            them. The address is in{" "}
            <Link
              to="/admin/site/community"
              className="text-tint hover:underline"
            >
              Site settings → Community
            </Link>
            .
          </>
        }
      >
        {query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : !data ? (
          <Loading />
        ) : (
          <>
            <PageAlert data={data} readOnly={readOnly} />
            {data.page === "published" && (
              <p className="flex items-center gap-2 text-muted-foreground">
                <MessagesSquare aria-hidden className="size-3.5" />
                <span>
                  Members find it at{" "}
                  <a
                    href={data.settings.path}
                    target="_blank"
                    rel="noreferrer"
                    className="text-tint hover:underline"
                  >
                    {data.settings.path}
                  </a>
                  .
                </span>
              </p>
            )}
            <SpacesCard data={data} readOnly={readOnly} />
            <EventsCard />
            <LevelsCard readOnly={readOnly} />
            <PointsCard readOnly={readOnly} />
            <ModeratorsCard data={data} readOnly={readOnly} />
            <ModerationCard data={data} readOnly={readOnly} />
            <JoiningCard data={data} readOnly={readOnly} />
            <ProfileFieldsCard readOnly={readOnly} />
            <DraftsCard data={data} readOnly={readOnly} />
            <BansCard data={data} readOnly={readOnly} />
          </>
        )}
      </SettingsPage>
    </div>
  );
}
