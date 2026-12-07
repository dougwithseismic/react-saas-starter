/*
 * A member's page at /members/<handle> (PRD 101, part A2). The page itself
 * holds no one's details, so it caches like any page and is kept out of
 * search engines; the browser asks for the profile, and the server decides
 * whether this visitor may see it. An old handle moves to the new one.
 */
import {
  type ProfileView,
  type ProfileVisibility,
  profileAddress,
  profilePath,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { Award, ExternalLink, MapPin } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { useHydrated } from "../../lib/ssr";
import { sessionOptions } from "../auth/queries";
import { MessageButton } from "../community/message-button";
import { cx, Section, WRAP } from "../site/blocks/pages/shared";
import { EText, SiteLink, useEditing } from "../site/kit/editable";
import { defineBlock } from "../site/kit/ui";
import { signInHref, signUpHref } from "../site/paywall/actions";
import { hostOf, ProfileAvatar, ProfileFieldList } from "./profile-parts";
import { membersLandingOptions, profileViewOptions } from "./queries";
import { editorSampleProfile } from "./sample";
import { MembersNote } from "./shared";

type Shown = Extract<ProfileView, { kind: "profile" }>;

const sample: Shown = {
  kind: "profile",
  profile: editorSampleProfile,
  visibility: editorSampleProfile.visibility,
  mine: false,
  manage: null,
};

const ownNotes: Record<ProfileVisibility, string> = {
  members: "Only members of the community see your page.",
  public:
    "Anyone with the link sees your page. It's kept out of search engines.",
  hidden: "Your profile is hidden: only you and admins see this page.",
};

const monthYear = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

function Profile({ view, editing }: { view: Shown; editing: boolean }) {
  const { profile } = view;
  const landing = useQuery({
    ...membersLandingOptions,
    enabled: view.mine && !editing,
  });
  const note = view.mine
    ? ownNotes[view.visibility]
    : view.manage && view.visibility === "hidden"
      ? "This profile is hidden. You see it because you're an admin."
      : null;
  return (
    <article className="mp-page">
      <header className="mp-head">
        <ProfileAvatar
          name={profile.displayName}
          src={profile.avatar}
          size="lg"
        />
        <div className="mp-names">
          <h1 className="t-h3 mp-name">{profile.displayName}</h1>
          <p className="mp-meta">
            <span>@{profile.handle}</span>
            {profile.location && (
              <span>
                <MapPin size={15} aria-hidden="true" />
                {profile.location}
              </span>
            )}
            <span>Member since {monthYear(profile.memberSince)}</span>
            {view.level && (
              <span className="mp-level">
                <Award size={15} aria-hidden="true" />
                Level {view.level.level}: {view.level.name}
              </span>
            )}
          </p>
        </div>
      </header>
      {profile.bio && <p className="t-body mp-bio">{profile.bio}</p>}
      <ProfileFieldList fields={profile.fields} className="mp-fields" />
      {profile.links.length > 0 && (
        <ul className="mp-link-list" aria-label="Links">
          {profile.links.map((link) => (
            <li key={link.url}>
              <a
                href={link.url}
                target="_blank"
                rel="nofollow ugc noopener noreferrer"
              >
                {link.label || hostOf(link.url)}
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      )}
      {note && (
        <p className="mp-visibility" role="note">
          {note}
        </p>
      )}
      {(view.mine || view.manage || view.userId) && (
        <div className="mh-actions">
          {!view.mine && view.userId && (
            <MessageButton
              userId={view.userId}
              name={profile.displayName}
              className="site-btn mh-btn-sm"
              variant="dark"
              problemClassName="mp-visibility"
            />
          )}
          {view.mine && landing.data?.ready && (
            <SiteLink
              href={landing.data.path}
              className="site-btn mh-btn-sm"
              data-variant="outline-dark"
            >
              Edit your profile
            </SiteLink>
          )}
          {view.manage && (
            <SiteLink href={view.manage} className="mh-text-btn">
              Open in Admin
            </SiteLink>
          )}
        </div>
      )}
    </article>
  );
}

/** No profile here this visitor may see: it's missing, or theirs to sign in for. */
function Missing({ path, signedOut }: { path: string; signedOut: boolean }) {
  return (
    <div className="mp-missing">
      <EText
        path="missingHeading"
        as="h1"
        className="t-h3"
        placeholder="Heading when there's no profile to show"
      />
      <EText
        path="missingText"
        as="p"
        multiline
        className="t-body co-muted"
        placeholder="What a visitor can do next"
      />
      {signedOut && (
        <div className="mh-actions">
          <SiteLink
            href={signInHref(path)}
            className="site-btn"
            data-variant="dark"
          >
            Sign in
          </SiteLink>
          <SiteLink
            href={signUpHref(path)}
            className="site-btn"
            data-variant="outline-dark"
          >
            Create an account
          </SiteLink>
        </div>
      )}
    </div>
  );
}

function MemberProfileView(_: {
  missingHeading?: string;
  missingText?: string;
}) {
  const editing = useEditing();
  const hydrated = useHydrated();
  const router = useRouter();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const handle = profileAddress(path);
  const live = hydrated && !editing;
  const view = useQuery({
    ...profileViewOptions(handle ?? ""),
    enabled: live && !!handle,
  });
  const session = useQuery({ ...sessionOptions, enabled: live });
  const moved = view.data?.kind === "moved" ? view.data.handle : null;
  useEffect(() => {
    if (moved)
      void router.navigate({ href: profilePath(moved), replace: true });
  }, [moved, router]);

  let body: ReactNode;
  if (editing)
    body = (
      <>
        <MembersNote>
          Each member's page shows their profile here, to whoever their settings
          allow. Without one to show, visitors see the heading and text below.
        </MembersNote>
        <Profile view={sample} editing />
        <div className="mh-editor-preview">
          <Missing path={path} signedOut />
        </div>
      </>
    );
  else if (!handle || view.data === null)
    body = (
      <Missing
        path={path}
        signedOut={live && session.isFetched && !session.data?.user}
      />
    );
  else if (view.data?.kind === "profile")
    body = <Profile view={view.data} editing={false} />;
  else if (view.isError)
    body = (
      <p className="mh-alert" role="alert">
        This profile didn't load. Refresh the page to try again.
      </p>
    );
  else body = <div className="mp-skeleton" aria-hidden="true" />;

  return (
    <Section className="mh-section">
      <div className={cx(WRAP, "mh-pad")}>{body}</div>
    </Section>
  );
}

export const MemberProfile = defineBlock(MemberProfileView, {
  label: "Member's page",
  fields: [
    { type: "text", key: "missingHeading", label: "Heading when missing" },
    {
      type: "text",
      key: "missingText",
      label: "Text when missing",
      multiline: true,
    },
  ],
});
