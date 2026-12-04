/*
 * The member's own profile on their home (PRD 101, part A2): their photo,
 * display name, handle, bio, location, links and who sees it, with a link
 * to their page at /members/<handle>. The photo is shrunk in the browser,
 * then cropped square on the server and kept as a private file. PRD 124
 * adds the fields the owner asks for, set in Admin → Community. A
 * read-only account (the demo) sees the form but can't save it.
 */
import {
  type MemberProfileInput,
  type MyProfile,
  memberProfileInputSchema,
  myProfileSchema,
  profileAvatarTypes,
  profileFieldLimits,
  profileFieldProblem,
  profileLimits,
  profilePath,
  profileProblem,
  profilesBase,
  profileVisibilities,
  profileVisibilityHints,
  profileVisibilityLabels,
} from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, Trash2 } from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { post, remove, upload } from "../../lib/api";
import { shrinkImage } from "../../lib/shrink-image";
import { SiteLink } from "../site/kit/editable";
import { defineBlock } from "../site/kit/ui";
import { ProfileAvatar } from "./profile-parts";
import { myProfileOptions, setMyProfile } from "./queries";
import { editorSampleProfile } from "./sample";
import { MembersNote, MembersSection, useMembersHome } from "./shared";

const base = "/api/members/profile";
const problemOf = (error: unknown) =>
  error instanceof Error ? error.message : "That didn't save. Try again.";
const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

type LinkRow = { key: number; label: string; url: string };
let nextKey = 0;
/** The form's copy of a profile, its links keyed so rows keep their place. */
const draftOf = (profile: MyProfile) => ({
  handle: profile.handle,
  displayName: profile.ownDisplayName,
  bio: profile.bio,
  location: profile.location,
  links: profile.links.map((link): LinkRow => ({ ...link, key: nextKey++ })),
  visibility: profile.visibility,
  fields: profile.answers,
});
type Draft = ReturnType<typeof draftOf>;

/** The photo, with add, change and remove. */
function Photo({ profile, locked }: { profile: MyProfile; locked: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const change = useMutation({
    mutationFn: async (file: File) =>
      upload(
        `${base}/avatar`,
        myProfileSchema,
        await shrinkImage(
          file,
          profileLimits.avatarSendSize,
          profileLimits.avatarBytes,
        ),
      ),
    onSuccess: setMyProfile,
  });
  const clear = useMutation({
    mutationFn: () => remove(`${base}/avatar`, myProfileSchema),
    onSuccess: setMyProfile,
  });
  const busy = change.isPending || clear.isPending;
  const blocked = locked || !profile.saved;
  const error = change.error ?? clear.error;
  return (
    <div className="mp-photo">
      <ProfileAvatar
        name={profile.displayName}
        src={profile.avatar}
        size="md"
      />
      <div className="mp-photo-side">
        <input
          ref={input}
          type="file"
          accept={profileAvatarTypes.join(",")}
          aria-label="Choose a photo"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) change.mutate(file);
          }}
        />
        <div className="mh-actions">
          <button
            type="button"
            className="site-btn mh-btn-sm"
            data-variant="outline-dark"
            disabled={blocked || busy}
            onClick={() => input.current?.click()}
          >
            {change.isPending
              ? "Uploading…"
              : profile.avatar
                ? "Change photo"
                : "Add a photo"}
          </button>
          {profile.avatar && (
            <button
              type="button"
              className="mh-text-btn"
              disabled={blocked || busy}
              onClick={() => clear.mutate()}
            >
              Remove photo
            </button>
          )}
        </div>
        <p className="mp-hint">
          {profile.saved
            ? "A square crop of a JPEG, PNG, WebP, AVIF or GIF."
            : "Save your profile first, then add a photo."}
        </p>
        {error && (
          <p className="mh-alert" role="alert">
            {problemOf(error)}
          </p>
        )}
      </div>
    </div>
  );
}

function ProfileForm({
  profile,
  locked,
}: {
  profile: MyProfile;
  locked: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState(() => draftOf(profile));
  const { handle, displayName, bio, location, links, visibility, fields } =
    draft;
  const [invalid, setInvalid] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (input: MemberProfileInput) =>
      post(base, myProfileSchema, input, "PUT"),
    onSuccess: (saved) => {
      setMyProfile(saved);
      setDraft(draftOf(saved));
    },
  });
  const edit = (change: (draft: Draft) => Partial<Draft>) => {
    setDraft((draft) => ({ ...draft, ...change(draft) }));
    setInvalid(null);
    save.reset();
  };
  const editLink = (key: number, change: Partial<LinkRow>) =>
    edit((draft) => ({
      links: draft.links.map((row) =>
        row.key === key ? { ...row, ...change } : row,
      ),
    }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (locked) return;
    // Only the answers changed, to fields asked now; an empty one clears
    // it. Those left alone aren't sent, so they're kept as they are.
    const changed = profile.fieldDefinitions
      .map((field) => ({ field, answer: (fields[field.id] ?? "").trim() }))
      .filter(
        ({ field, answer }) => answer !== (profile.answers[field.id] ?? ""),
      );
    const wrong = changed
      .map(({ field, answer }) =>
        answer ? profileFieldProblem(field, answer) : null,
      )
      .find(Boolean);
    if (wrong) {
      setInvalid(wrong);
      return;
    }
    const parsed = memberProfileInputSchema.safeParse({
      ...draft,
      links: links
        .filter((link) => link.label.trim() || link.url.trim())
        .map(({ label, url }) => ({ label, url })),
      fields: changed.length
        ? Object.fromEntries(
            changed.map(({ field, answer }) => [field.id, answer]),
          )
        : undefined,
    });
    if (!parsed.success) {
      setInvalid(profileProblem(parsed.error));
      return;
    }
    save.mutate(parsed.data);
  };
  const handleFrozen = !!profile.handleFreeAt;
  return (
    <form className="mp-form" onSubmit={submit} noValidate>
      <div className="mp-field">
        <label className="mp-label" htmlFor={`${id}-name`}>
          Display name
        </label>
        <input
          id={`${id}-name`}
          className="mp-input"
          value={displayName}
          maxLength={profileLimits.displayName}
          placeholder={profile.accountName}
          autoComplete="nickname"
          onChange={(event) => {
            const displayName = event.target.value;
            edit(() => ({ displayName }));
          }}
        />
        <p className="mp-hint">Leave it empty to show {profile.accountName}.</p>
      </div>
      <div className="mp-field">
        <label className="mp-label" htmlFor={`${id}-handle`}>
          Handle
        </label>
        <div className="mp-handle">
          <span className="mp-handle-prefix" aria-hidden="true">
            {profilesBase}/
          </span>
          <input
            id={`${id}-handle`}
            className="mp-input"
            value={handle}
            maxLength={profileLimits.handleMax}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            disabled={handleFrozen}
            aria-describedby={`${id}-handle-hint`}
            onChange={(event) => {
              const handle = event.target.value;
              edit(() => ({ handle }));
            }}
          />
        </div>
        <p className="mp-hint" id={`${id}-handle-hint`}>
          {profile.handleFreeAt
            ? `You changed it recently. You can change it again on ${longDate(profile.handleFreeAt)}.`
            : "Lowercase letters, numbers and hyphens. You can change it once a month; the old address keeps working."}
        </p>
      </div>
      <div className="mp-field">
        <label className="mp-label" htmlFor={`${id}-bio`}>
          Bio
        </label>
        <textarea
          id={`${id}-bio`}
          className="mp-input"
          value={bio}
          maxLength={profileLimits.bio}
          rows={3}
          onChange={(event) => {
            const bio = event.target.value;
            edit(() => ({ bio }));
          }}
        />
        <span className="mp-hint mp-counter" aria-hidden="true">
          {bio.length}/{profileLimits.bio}
        </span>
      </div>
      <div className="mp-field">
        <label className="mp-label" htmlFor={`${id}-location`}>
          Location <span className="mp-hint">(optional)</span>
        </label>
        <input
          id={`${id}-location`}
          className="mp-input"
          value={location}
          maxLength={profileLimits.location}
          autoComplete="address-level2"
          onChange={(event) => {
            const location = event.target.value;
            edit(() => ({ location }));
          }}
        />
      </div>
      <fieldset className="mh-fieldset mp-links">
        <legend className="mp-label">Links</legend>
        {links.map((link, index) => (
          <div key={link.key} className="mp-link-row">
            <div className="mp-link-inputs">
              <input
                className="mp-input"
                aria-label={`Link ${index + 1} label`}
                placeholder="Label, like Portfolio"
                value={link.label}
                maxLength={profileLimits.linkLabel}
                onChange={(event) =>
                  editLink(link.key, { label: event.target.value })
                }
              />
              <input
                className="mp-input"
                type="url"
                inputMode="url"
                aria-label={`Link ${index + 1} address`}
                placeholder="https://"
                value={link.url}
                maxLength={profileLimits.url}
                onChange={(event) =>
                  editLink(link.key, { url: event.target.value })
                }
              />
            </div>
            <button
              type="button"
              className="mp-icon-btn"
              aria-label={`Remove link ${index + 1}`}
              onClick={() =>
                edit((draft) => ({
                  links: draft.links.filter((row) => row.key !== link.key),
                }))
              }
            >
              <Trash2 size={18} aria-hidden="true" />
            </button>
          </div>
        ))}
        {links.length < profileLimits.links && (
          <button
            type="button"
            className="mh-text-btn"
            onClick={() =>
              edit((draft) => ({
                links: [...draft.links, { key: nextKey++, label: "", url: "" }],
              }))
            }
          >
            Add a link
          </button>
        )}
      </fieldset>
      {profile.fieldDefinitions.map((field) => {
        const value = fields[field.id] ?? "";
        const set = (next: string) =>
          edit((draft) => ({ fields: { ...draft.fields, [field.id]: next } }));
        const fieldId = `${id}-field-${field.id}`;
        return (
          <div key={field.id} className="mp-field">
            <label className="mp-label" htmlFor={fieldId}>
              {field.label}{" "}
              <span className="mp-hint">
                {field.private
                  ? "(only you and admins see this)"
                  : "(optional)"}
              </span>
            </label>
            {field.kind === "choice" ? (
              <select
                id={fieldId}
                className="mp-input"
                value={field.options.includes(value) ? value : ""}
                onChange={(event) => set(event.target.value)}
              >
                <option value="">Not set</option>
                {field.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={fieldId}
                className="mp-input"
                type={field.kind === "link" ? "url" : "text"}
                inputMode={field.kind === "link" ? "url" : undefined}
                placeholder={field.kind === "link" ? "https://" : undefined}
                value={value}
                maxLength={
                  field.kind === "link"
                    ? profileLimits.url
                    : profileFieldLimits.text
                }
                onChange={(event) => set(event.target.value)}
              />
            )}
          </div>
        );
      })}
      <fieldset className="mh-fieldset">
        <legend className="mp-label">Who sees your profile</legend>
        {profileVisibilities.map((choice) => (
          <div key={choice}>
            <label className="mh-choice">
              <input
                type="radio"
                name={`${id}-visibility`}
                checked={visibility === choice}
                onChange={() => edit(() => ({ visibility: choice }))}
              />
              {profileVisibilityLabels[choice]}
            </label>
            <p className="mp-hint mp-choice-hint">
              {profileVisibilityHints[choice]}
            </p>
          </div>
        ))}
      </fieldset>
      {(invalid || save.error) && (
        <p className="mh-alert" role="alert">
          {invalid ?? problemOf(save.error)}
        </p>
      )}
      <div className="mh-actions">
        <button
          type="submit"
          className="site-btn mh-btn"
          data-variant="dark"
          disabled={locked || save.isPending}
        >
          {save.isPending ? "Saving…" : "Save profile"}
        </button>
        {profile.saved && (
          <SiteLink href={profilePath(profile.handle)} className="mh-text-btn">
            View your page
          </SiteLink>
        )}
        <span role="status" className="t-sm mh-saved">
          {save.isSuccess && (
            <>
              <Check size={16} aria-hidden="true" /> Saved
            </>
          )}
        </span>
      </div>
    </form>
  );
}

function MembersProfileView(_: { heading?: string }) {
  const { state, editing } = useMembersHome();
  const query = useQuery({
    ...myProfileOptions,
    enabled: state === "member",
  });
  if (state === "signed-out" || state === "loading") return null;
  const profile = editing ? editorSampleProfile : query.data;
  return (
    <MembersSection label="heading">
      {editing && (
        <MembersNote>
          Each member edits their own profile here: their photo, name, handle,
          bio, location, links and who sees it.
        </MembersNote>
      )}
      {profile ? (
        <div className="mh-card">
          {profile.readOnly && (
            <p className="mp-visibility" role="note">
              This account is read-only: you can look around, but not save a
              profile.
            </p>
          )}
          <Photo profile={profile} locked={editing || profile.readOnly} />
          <ProfileForm profile={profile} locked={editing || profile.readOnly} />
        </div>
      ) : query.isError ? (
        <p className="mh-alert" role="alert">
          {problemOf(query.error)}
        </p>
      ) : (
        <div className="mh-skeleton" />
      )}
    </MembersSection>
  );
}

export const MembersProfile = defineBlock(MembersProfileView, {
  label: "Your profile",
  fields: [{ type: "text", key: "heading", label: "Heading" }],
});
