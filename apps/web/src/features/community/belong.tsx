/*
 * Belonging (PRD 102, part C): the member directory and the levels page
 * with its leaderboard. Filters and the leaderboard's window live in the
 * address, so a filtered directory or a window can be shared and reloaded.
 * PRD 124 adds the owner's profile fields to the cards, and a filter for
 * each list field.
 */
import {
  type CommunityDirectoryQuery,
  type CommunityLevelsView,
  type CommunityOverview,
  communityHref,
  communityLevelCount,
  communityPointKinds,
  communityPointLabels,
  type DirectoryCard,
  directoryFieldFilterLimit,
  directoryFieldFilterOf,
  directoryFieldFilterPairs,
  directoryFieldFilterSchema,
  directoryJoined,
  directoryJoinedLabels,
  type LeaderboardWindow,
  leaderboardWindowLabels,
  leaderboardWindowSchema,
  leaderboardWindows,
  type ProfileField,
  pointsLabel,
  unlockLevels,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { Lock, MapPin, Search } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { ProfileFieldList } from "../members/profile-parts";
import { SiteLink } from "../site/kit/editable";
import { queryString } from "../store/queries";
import { AuthorBadge, AuthorName, Avatar, LevelBadge } from "./body";
import { SignInCard } from "./gate";
import { MessageButton } from "./message-button";
import { directoryOptions, levelsOptions, problemOf } from "./queries";

const number = new Intl.NumberFormat("en-GB");

function Crumbs({ base, title }: { base: string; title: string }) {
  return (
    <nav className="cm-crumbs" aria-label="Breadcrumb">
      <SiteLink href={communityHref.home(base)}>Community</SiteLink>
      <span aria-hidden="true">/</span>
      <span>{title}</span>
    </nav>
  );
}

function Problem({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="cm-empty" role="alert">
      <p>{problemOf(error)}</p>
      <button
        type="button"
        className="site-btn"
        data-variant="outline-dark"
        onClick={retry}
      >
        Try again
      </button>
    </div>
  );
}

/* The member directory ----------------------------------------------------- */

/** The directory's filters as the address has them. */
function directoryQueryOf(searchStr: string): Partial<CommunityDirectoryQuery> {
  const params = new URLSearchParams(searchStr);
  const level = Number(params.get("level"));
  const page = Number(params.get("page"));
  const joined = params.get("joined");
  const field = params
    .getAll("field")
    .filter((each) => directoryFieldFilterSchema.safeParse(each).success)
    .slice(0, directoryFieldFilterLimit);
  return {
    q: params.get("q")?.trim() || undefined,
    location: params.get("location")?.trim() || undefined,
    field: field.length ? field : undefined,
    level:
      Number.isInteger(level) && level > 1 && level <= communityLevelCount
        ? level
        : undefined,
    joined:
      joined && (directoryJoined as readonly string[]).includes(joined)
        ? (joined as CommunityDirectoryQuery["joined"])
        : undefined,
    page: Number.isInteger(page) && page > 1 ? page : undefined,
  };
}

const isFiltered = (query: Partial<CommunityDirectoryQuery>) =>
  !!query.q ||
  !!query.location ||
  !!query.level ||
  !!query.joined ||
  !!query.field?.length;

const directoryHref = (base: string, query: Partial<CommunityDirectoryQuery>) =>
  communityHref.members(base) +
  queryString({
    ...query,
    joined: query.joined === "any" ? undefined : query.joined,
  });

/** The answer a list field is filtered by, or "". */
const filteredAnswer = (
  query: Partial<CommunityDirectoryQuery>,
  fieldId: string,
) =>
  directoryFieldFilterPairs(query.field ?? []).find(
    (pair) => pair.fieldId === fieldId,
  )?.value ?? "";

/** The filters with this field's answer changed ("" takes it off). */
const withAnswer = (
  query: Partial<CommunityDirectoryQuery>,
  fieldId: string,
  value: string,
) => {
  const field = directoryFieldFilterPairs(query.field ?? [])
    .filter((pair) => pair.fieldId !== fieldId)
    .map((pair) => directoryFieldFilterOf(pair.fieldId, pair.value));
  if (value) field.push(directoryFieldFilterOf(fieldId, value));
  return field.length ? field : undefined;
};

const joinedOn = (at: string) =>
  new Date(at).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

function MemberCard({ member }: { member: DirectoryCard }) {
  return (
    <li className="cm-card cm-member">
      <div className="cm-member-head">
        <Avatar author={member} size={48} />
        <div className="cm-member-who">
          <p className="cm-member-name">
            <AuthorName author={member} />
            <AuthorBadge role={member.role} level={member.level} />
          </p>
          <p className="cm-muted cm-small">
            {member.location && (
              <>
                <MapPin size={13} aria-hidden="true" /> {member.location} ·{" "}
              </>
            )}
            Joined {joinedOn(member.joinedAt)}
          </p>
        </div>
      </div>
      {member.bio && <p className="cm-member-bio">{member.bio}</p>}
      <ProfileFieldList fields={member.fields} className="cm-member-fields" />
      {member.posts.length > 0 && (
        <div className="cm-member-posts">
          <p className="cm-muted cm-small">Recent posts</p>
          <ul>
            {member.posts.map((post) => (
              <li key={post.href}>
                <SiteLink href={post.href}>{post.title}</SiteLink>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="cm-actions-row">
        <MessageButton
          userId={member.id}
          name={member.name}
          className="cm-action"
        />
      </div>
    </li>
  );
}

function DirectoryFilters({
  base,
  query,
  fields,
}: {
  base: string;
  query: Partial<CommunityDirectoryQuery>;
  /** The owner's profile fields that show here: a filter for each list. */
  fields: ProfileField[];
}) {
  const router = useRouter();
  const id = useId();
  const [q, setQ] = useState(query.q ?? "");
  const [location, setLocation] = useState(query.location ?? "");
  useEffect(() => setQ(query.q ?? ""), [query.q]);
  useEffect(() => setLocation(query.location ?? ""), [query.location]);
  const go = (next: Partial<CommunityDirectoryQuery>) =>
    void router.navigate({
      href: directoryHref(base, { ...query, ...next, page: undefined }),
    });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    go({ q: q.trim() || undefined, location: location.trim() || undefined });
  };
  const filtered = isFiltered(query);
  const lists = fields.filter((field) => field.kind === "choice");
  return (
    <form
      className="cm-filters"
      data-fields={lists.length > 0 || undefined}
      onSubmit={submit}
      aria-label="Find members"
    >
      <div className="cm-field cm-filter-grow">
        <label htmlFor={`${id}-q`}>Search</label>
        <div className="cm-search">
          <Search size={16} aria-hidden="true" className="cm-search-icon" />
          <input
            id={`${id}-q`}
            type="search"
            className="cm-input"
            value={q}
            maxLength={100}
            placeholder="Name or what they do"
            onChange={(event) => setQ(event.target.value)}
          />
        </div>
      </div>
      <div className="cm-field">
        <label htmlFor={`${id}-location`}>Location</label>
        <input
          id={`${id}-location`}
          className="cm-input"
          value={location}
          maxLength={100}
          placeholder="Anywhere"
          onChange={(event) => setLocation(event.target.value)}
        />
      </div>
      <div className="cm-field">
        <label htmlFor={`${id}-level`}>Level</label>
        <select
          id={`${id}-level`}
          className="cm-input"
          value={query.level ?? ""}
          onChange={(event) =>
            go({ level: Number(event.target.value) || undefined })
          }
        >
          <option value="">Any level</option>
          {unlockLevels.map((level) => (
            <option key={level} value={level}>
              Level {level} and up
            </option>
          ))}
        </select>
      </div>
      <div className="cm-field">
        <label htmlFor={`${id}-joined`}>Joined</label>
        <select
          id={`${id}-joined`}
          className="cm-input"
          value={query.joined ?? "any"}
          onChange={(event) =>
            go({
              joined: event.target.value as CommunityDirectoryQuery["joined"],
            })
          }
        >
          {directoryJoined.map((joined) => (
            <option key={joined} value={joined}>
              {directoryJoinedLabels[joined]}
            </option>
          ))}
        </select>
      </div>
      {lists.map((field) => {
        const answer = filteredAnswer(query, field.id);
        // An answer since taken off the list still shows, so the filter
        // doesn't read "Any" while it's on.
        const options =
          answer && !field.options.includes(answer)
            ? [...field.options, answer]
            : field.options;
        return (
          <div key={field.id} className="cm-field">
            <label htmlFor={`${id}-field-${field.id}`}>{field.label}</label>
            <select
              id={`${id}-field-${field.id}`}
              className="cm-input"
              value={answer}
              onChange={(event) =>
                go({ field: withAnswer(query, field.id, event.target.value) })
              }
            >
              <option value="">Any</option>
              {options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
        );
      })}
      <div className="cm-filter-actions">
        <button type="submit" className="site-btn" data-variant="dark">
          Find
        </button>
        {filtered && (
          <SiteLink
            href={communityHref.members(base)}
            className="cm-link-button"
          >
            Clear
          </SiteLink>
        )}
      </div>
    </form>
  );
}

export function MembersView({
  base,
  overview,
}: {
  base: string;
  overview: CommunityOverview;
}) {
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const query = directoryQueryOf(searchStr);
  const directory = useQuery({
    ...directoryOptions(query),
    enabled: overview.signedIn,
  });
  const head = (
    <header className="cm-space-head">
      <h1 className="cm-space-title">Members</h1>
      <p className="cm-muted cm-small">
        Everyone whose profile shows to members. Find people near you or who
        know what you need.
      </p>
    </header>
  );
  if (!overview.signedIn)
    return (
      <div className="cm-thread">
        <Crumbs base={base} title="Members" />
        {head}
        <SignInCard
          path={communityHref.members(base)}
          text="Sign in to see who's in the community."
        />
      </div>
    );
  const data = directory.data;
  const page = query.page ?? 1;
  return (
    <div className="cm-thread cm-members">
      <Crumbs base={base} title="Members" />
      {head}
      <DirectoryFilters
        base={base}
        query={query}
        fields={directory.data?.fields ?? []}
      />
      {directory.isError && !data ? (
        <Problem
          error={directory.error}
          retry={() => void directory.refetch()}
        />
      ) : !data ? (
        <div className="cm-list" aria-busy="true">
          <span className="cm-sr">Loading the members</span>
          {[0, 1, 2].map((n) => (
            <div key={n} className="cm-card cm-skeleton" />
          ))}
        </div>
      ) : data.members.length === 0 ? (
        <div className="cm-empty">
          {page > 1 ? (
            // Past the last page (an old link): the count comes back 0 too.
            <>
              <p>This page is past the end of the list.</p>
              <SiteLink
                href={directoryHref(base, { ...query, page: undefined })}
                className="cm-link-button"
              >
                Go to the first page
              </SiteLink>
            </>
          ) : isFiltered(query) ? (
            <>
              <p>No members match those filters.</p>
              <SiteLink
                href={communityHref.members(base)}
                className="cm-link-button"
              >
                Show everyone
              </SiteLink>
            </>
          ) : (
            <>
              <p>
                No member profiles yet. Members show here once they save a
                profile that members can see.
              </p>
              {!overview.readOnly && (
                // Members without a profile can still be messaged by name.
                <SiteLink
                  href={communityHref.newMessage(base)}
                  className="cm-link-button"
                >
                  Message a member by name
                </SiteLink>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          <p className="cm-muted cm-small" role="status">
            {data.total === 1
              ? "1 member"
              : `${number.format(data.total)} members`}
          </p>
          <ul className="cm-member-grid" aria-busy={directory.isFetching}>
            {data.members.map((member) => (
              <MemberCard key={member.id} member={member} />
            ))}
          </ul>
          {data.pages > 1 && (
            <nav className="cm-pager" aria-label="Pages">
              {page > 1 ? (
                <SiteLink
                  href={directoryHref(base, { ...query, page: page - 1 })}
                  className="cm-link-button"
                >
                  Previous
                </SiteLink>
              ) : (
                <span />
              )}
              <span className="cm-muted cm-small">
                Page {data.page} of {data.pages}
              </span>
              {page < data.pages ? (
                <SiteLink
                  href={directoryHref(base, { ...query, page: page + 1 })}
                  className="cm-link-button"
                >
                  Next
                </SiteLink>
              ) : (
                <span />
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}

/* Levels and the leaderboard ------------------------------------------------ */

/** The member's level, with how far they are from its start to the next. */
function MyLevel({
  me,
  start,
}: {
  me: NonNullable<CommunityLevelsView["me"]>;
  /** The points this level starts at. */
  start: number;
}) {
  const next = me.next;
  const from = me.points;
  const share = next
    ? Math.max(0, Math.min(1, (from - start) / (next.at - start)))
    : 1;
  return (
    <section className="cm-card cm-my-level" aria-labelledby="cm-my-level">
      <div className="cm-my-level-head">
        <span className="cm-level cm-level-big" aria-hidden="true">
          {me.level}
        </span>
        <div>
          <h2 id="cm-my-level" className="cm-strong">
            Level {me.level}: {me.name}
          </h2>
          <p className="cm-muted cm-small">
            You have {pointsLabel(me.points)}.
          </p>
        </div>
      </div>
      {next ? (
        <>
          <div
            className="cm-progress"
            role="progressbar"
            aria-label={`Progress to level ${next.level}`}
            aria-valuemin={start}
            aria-valuemax={next.at}
            aria-valuenow={Math.max(start, from)}
          >
            <span style={{ width: `${share * 100}%` }} />
          </div>
          <p className="cm-small">
            {pointsLabel(next.at - from)} to Level {next.level}: {next.name}
          </p>
        </>
      ) : (
        <p className="cm-small">That's the top level. Thank you.</p>
      )}
    </section>
  );
}

function Leaderboard({
  base,
  board,
}: {
  base: string;
  board: NonNullable<CommunityLevelsView["leaderboard"]>;
}) {
  return (
    <section className="cm-replies-section" aria-labelledby="cm-leaderboard">
      <div className="cm-leaderboard-head">
        <h2 id="cm-leaderboard" className="cm-section-title">
          Leaderboard
        </h2>
        <nav className="cm-windows" aria-label="Leaderboard period">
          {leaderboardWindows.map((window) => (
            <SiteLink
              key={window}
              href={`${communityHref.leaderboard(base)}?window=${window}`}
              className="cm-window"
              aria-current={window === board.window ? "page" : undefined}
            >
              {leaderboardWindowLabels[window]}
            </SiteLink>
          ))}
        </nav>
      </div>
      {board.rows.length === 0 ? (
        <div className="cm-empty">
          <p>
            Nobody has earned points{" "}
            {board.window === "all" ? "yet" : "in this period"}. Reactions,
            answers, finished courses and events all count.
          </p>
        </div>
      ) : (
        <ol className="cm-board">
          {board.rows.map((row) => (
            <li key={row.id} className="cm-board-row">
              <span className="cm-board-rank">{row.rank}</span>
              <Avatar author={row} size={32} />
              <span className="cm-board-name">
                <AuthorName author={row} />
                <LevelBadge level={row.level} />
              </span>
              <span className="cm-board-points">
                {number.format(row.points)}
                <span className="cm-sr"> points</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {!board.me.listed && (
        <p className="cm-small cm-board-me">
          {board.me.rank
            ? `You're number ${board.me.rank} with ${pointsLabel(board.me.points)}.`
            : board.window === "all"
              ? "You're not on the board yet. Your first points put you on it."
              : "You haven't earned points in this period yet."}
        </p>
      )}
    </section>
  );
}

function LevelList({ view }: { view: CommunityLevelsView }) {
  const mine = view.me.level;
  return (
    <section className="cm-replies-section" aria-labelledby="cm-levels">
      <h2 id="cm-levels" className="cm-section-title">
        Levels
      </h2>
      <ol className="cm-levels">
        {view.levels.map((level) => (
          <li
            key={level.level}
            className="cm-levels-row"
            data-reached={level.level <= mine || undefined}
          >
            <span className="cm-level" aria-hidden="true">
              {level.level}
            </span>
            <div className="cm-levels-text">
              <p className="cm-strong">
                Level {level.level}: {level.name}
              </p>
              <p className="cm-muted cm-small">
                {level.at === 0
                  ? "Everyone starts here"
                  : `From ${pointsLabel(level.at)}`}
              </p>
              {level.unlocks.length > 0 && (
                <ul className="cm-unlocks">
                  {level.unlocks.map((unlock) => (
                    <li key={unlock.href}>
                      {level.level > mine && (
                        <Lock size={13} aria-label="Locked" />
                      )}{" "}
                      Unlocks{" "}
                      {unlock.kind === "space" ? "the space " : "the course "}
                      <SiteLink href={unlock.href}>{unlock.name}</SiteLink>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function HowPoints({ view }: { view: CommunityLevelsView }) {
  return (
    <section className="cm-replies-section" aria-labelledby="cm-how-points">
      <h2 id="cm-how-points" className="cm-section-title">
        How points work
      </h2>
      <ul className="cm-points-list">
        {communityPointKinds.map((kind) => (
          <li key={kind}>
            <span>{communityPointLabels[kind]}</span>
            <span className="cm-strong">+{view.points[kind]}</span>
          </li>
        ))}
      </ul>
      <p className="cm-muted cm-small">
        Your own reactions don't count, and one person's reactions count{" "}
        {view.reactionCap === 1 ? "once" : `up to ${view.reactionCap} times`} a
        day. Points go if a post is removed or a reaction taken back.
      </p>
    </section>
  );
}

export function LeaderboardView({
  base,
  overview,
}: {
  base: string;
  overview: CommunityOverview;
}) {
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const window: LeaderboardWindow =
    leaderboardWindowSchema.safeParse(
      new URLSearchParams(searchStr).get("window"),
    ).data ?? "month";
  const levels = useQuery({
    ...levelsOptions(window),
    enabled: overview.signedIn,
  });
  const title =
    levels.data && !levels.data.leaderboard ? "Levels" : "Leaderboard";
  const head = (
    <header className="cm-space-head">
      <h1 className="cm-space-title">{title}</h1>
      <p className="cm-muted cm-small">
        Members earn points when others find what they share useful, and higher
        levels open more of the community.
      </p>
    </header>
  );
  if (!overview.signedIn)
    return (
      <div className="cm-thread">
        <Crumbs base={base} title="Leaderboard" />
        {head}
        <SignInCard
          path={communityHref.leaderboard(base)}
          text="Sign in to see the levels and the leaderboard."
        />
      </div>
    );
  const view = levels.data;
  return (
    <div className="cm-thread cm-belong">
      <Crumbs base={base} title={title} />
      {head}
      {levels.isError && !view ? (
        <Problem error={levels.error} retry={() => void levels.refetch()} />
      ) : !view ? (
        <div className="cm-card cm-skeleton cm-skeleton-tall" aria-busy="true">
          <span className="cm-sr">Loading the levels</span>
        </div>
      ) : (
        <>
          <MyLevel
            me={view.me}
            start={view.levels[view.me.level - 1]?.at ?? 0}
          />
          {view.leaderboard && (
            <Leaderboard base={base} board={view.leaderboard} />
          )}
          <LevelList view={view} />
          <HowPoints view={view} />
        </>
      )}
    </div>
  );
}
