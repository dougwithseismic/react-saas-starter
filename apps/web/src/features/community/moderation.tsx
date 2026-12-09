/*
 * The moderation queue (PRD 102, part A2), at the community's
 * `/moderation`, for moderators and admins: reported posts and replies in
 * the spaces they moderate (grouped per post, with the reasons and notes
 * but never who reported), posts held for approval, and who's muted. A
 * report waiting past the community's limit is marked; admins see those
 * from every space. Admins can also ban the author from the community,
 * and see pairs who react to each other enough to look like a ring
 * (part C), to dismiss or correct in Admin → Community → Levels. Requests
 * to join (PRD 124, part A) wait here too, with their answers: the
 * community's for admins, a space's for its moderators. Admins and
 * moderators of every space also see reported direct messages (PRD 118,
 * part A), each with the few messages around it and nothing more.
 */
import {
  type CommunityMuteInput,
  type CommunityQueue,
  type CommunityQueueItem,
  type CommunityReportInput,
  type CommunityReportReason,
  type CommunityResolution,
  communityExcerpt,
  communityHref,
  communityMuteDays,
  communityReportLimits,
  communityReportReasonLabels,
  communityReportReasons,
  type DirectMessageReportItem,
  isSampleData,
  type JoinDecision,
  type JoinRequest,
  pointRingDays,
  pointRingMin,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { SiteLink } from "../site/kit/editable";
import { AuthorName, ConfirmButton, Popover, SampleBadge, When } from "./body";
import {
  messageReportsOptions,
  messagesKey,
  resolveMessageReport,
} from "./message-queries";
import {
  adminCommunity,
  adminPoints,
  approvePost,
  decideJoin,
  declinePost,
  moderationOptions,
  muteMember,
  pointFlagsOptions,
  problemOf,
  refreshCommunity,
  reportPost,
  resolveReports,
  unmuteMember,
} from "./queries";

const resolutionLabels: Record<CommunityResolution, string> = {
  dismiss: "Leave it up",
  hide: "Hide",
  delete: "Delete",
};

/**
 * Mutes someone: in one of the spaces the viewer moderates (or every space,
 * when they may), for a few days or until unmuted, with a reason only
 * moderators see.
 */
export function MuteButton({
  userId,
  name,
  spaces,
  everywhere,
  space,
}: {
  userId: string;
  name: string;
  /** The spaces the viewer moderates. */
  spaces: { id: string; name: string }[];
  everywhere: boolean;
  /** The space to start with. */
  space?: string;
}) {
  const id = useId();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [spaceId, setSpaceId] = useState<string>(
    space ?? spaces[0]?.id ?? "all",
  );
  const [days, setDays] = useState<string>("7");
  const [reason, setReason] = useState("");
  const mute = useMutation({
    mutationFn: (input: CommunityMuteInput) => muteMember(input),
    onSuccess: () => {
      setOpen(false);
      setReason("");
      void refreshCommunity(client);
    },
  });
  if (!spaces.length && !everywhere) return null;
  return (
    <Popover
      label={`Mute ${name}`}
      open={open}
      onOpenChange={setOpen}
      trigger={(props) => (
        <button type="button" className="cm-action" {...props}>
          Mute
        </button>
      )}
    >
      <form
        className="cm-mute-form"
        onSubmit={(event) => {
          event.preventDefault();
          mute.mutate({
            userId,
            spaceId: spaceId === "all" ? null : spaceId,
            days: days === "always" ? null : Number(days),
            reason: reason.trim(),
          });
        }}
      >
        <p className="cm-small">
          {name} can still read, but can't post, reply or react there.
        </p>
        <div className="cm-field">
          <label htmlFor={`${id}-space`}>Where</label>
          <select
            id={`${id}-space`}
            className="cm-input"
            value={spaceId}
            onChange={(event) => setSpaceId(event.target.value)}
          >
            {spaces.map((each) => (
              <option key={each.id} value={each.id}>
                {each.name}
              </option>
            ))}
            {everywhere && <option value="all">Every space</option>}
          </select>
        </div>
        <div className="cm-field">
          <label htmlFor={`${id}-days`}>For</label>
          <select
            id={`${id}-days`}
            className="cm-input"
            value={days}
            onChange={(event) => setDays(event.target.value)}
          >
            {communityMuteDays.map((count) => (
              <option key={count} value={String(count)}>
                {count === 1 ? "1 day" : `${count} days`}
              </option>
            ))}
            <option value="always">Until I unmute them</option>
          </select>
        </div>
        <div className="cm-field">
          <label htmlFor={`${id}-reason`}>Reason (moderators only)</label>
          <input
            id={`${id}-reason`}
            className="cm-input"
            value={reason}
            maxLength={300}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        {mute.isError && (
          <p role="alert" className="cm-problem">
            {problemOf(mute.error)}
          </p>
        )}
        <div className="cm-actions">
          <button
            type="submit"
            className="site-btn"
            data-variant="dark"
            disabled={mute.isPending}
          >
            {mute.isPending ? "Muting…" : "Mute"}
          </button>
        </div>
      </form>
    </Popover>
  );
}

/**
 * A member's report of a post or reply: a reason and an optional note for
 * the space's moderators, who never see who reported it. `send` reports
 * something else the same way (a comment on a lesson or post, PRD 101).
 */
export function ReportButton({
  postId,
  send,
  told = "The moderators will take a look. You'll hear what they did in the bell, and they won't know it was you.",
}: {
  postId?: string;
  send?: (input: CommunityReportInput) => Promise<{ already: boolean }>;
  /** What happens next, once it's sent. */
  told?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<CommunityReportReason>("spam");
  const [note, setNote] = useState("");
  const report = useMutation({
    mutationFn: () => {
      const input = { reason, note: note.trim() };
      if (send) return send(input);
      if (!postId) throw new Error("Nothing to report.");
      return reportPost(postId, input);
    },
  });
  return (
    <Popover
      label="Report to the moderators"
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next && report.isSuccess) report.reset();
      }}
      trigger={(props) => (
        <button type="button" className="cm-action" {...props}>
          Report
        </button>
      )}
    >
      {report.isSuccess ? (
        <div className="cm-report-form" role="status">
          <p className="cm-strong">
            {report.data.already
              ? "You've reported this already"
              : "Thanks for telling us"}
          </p>
          <p className="cm-small">{told}</p>
        </div>
      ) : (
        <form
          className="cm-report-form"
          onSubmit={(event) => {
            event.preventDefault();
            report.mutate();
          }}
        >
          <fieldset className="cm-choices">
            <legend className="cm-strong">What's wrong with it?</legend>
            {communityReportReasons.map((each) => (
              <label key={each} className="cm-check">
                <input
                  type="radio"
                  name={`${id}-reason`}
                  value={each}
                  checked={reason === each}
                  onChange={() => setReason(each)}
                />
                {communityReportReasonLabels[each]}
              </label>
            ))}
          </fieldset>
          <div className="cm-field">
            <label htmlFor={`${id}-note`}>A note for the moderators</label>
            <textarea
              id={`${id}-note`}
              className="cm-input cm-textarea"
              rows={3}
              value={note}
              maxLength={communityReportLimits.note}
              placeholder="Optional"
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          {report.isError && (
            <p role="alert" className="cm-problem">
              {problemOf(report.error)}
            </p>
          )}
          <div className="cm-actions">
            <button
              type="submit"
              className="site-btn"
              data-variant="dark"
              disabled={report.isPending}
            >
              {report.isPending ? "Sending…" : "Report"}
            </button>
          </div>
        </form>
      )}
    </Popover>
  );
}

/** A moderator's approve or decline of a post or reply held for approval. */
export function ApprovalButtons({ postId }: { postId: string }) {
  const client = useQueryClient();
  const act = useMutation({
    mutationFn: (approve: boolean) =>
      approve ? approvePost(postId) : declinePost(postId),
    onSuccess: () => void refreshCommunity(client),
  });
  return (
    <>
      <button
        type="button"
        className="cm-action"
        disabled={act.isPending}
        onClick={() => act.mutate(true)}
      >
        Approve
      </button>
      <ConfirmButton
        label="Decline"
        question="Decline it? Its author is told it wasn't approved."
        disabled={act.isPending}
        onConfirm={() => act.mutate(false)}
      />
      {act.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(act.error)}
        </p>
      )}
    </>
  );
}

/** An admin's ban: out of the community, with billing and courses kept. */
export function BanButton({ userId, name }: { userId: string; name: string }) {
  const client = useQueryClient();
  const ban = useMutation({
    mutationFn: () => adminCommunity.ban({ userId }),
    onSuccess: () => void refreshCommunity(client),
  });
  return (
    <>
      <ConfirmButton
        label="Ban"
        question={`Ban ${name} from the community? Their plan and courses stay.`}
        disabled={ban.isPending}
        onConfirm={() => ban.mutate()}
      />
      {ban.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(ban.error)}
        </p>
      )}
    </>
  );
}

function QueueCard({
  item,
  queue,
}: {
  item: CommunityQueueItem;
  queue: CommunityQueue;
}) {
  const client = useQueryClient();
  const act = useMutation({
    mutationFn: (action: CommunityResolution) =>
      resolveReports(item.post.id, action),
    onSuccess: () => void refreshCommunity(client),
  });
  const { post, reports } = item;
  const excerpt = communityExcerpt(post.body, 280);
  // The server refuses to mute an admin or this space's moderator, or to
  // ban an admin, so neither is offered.
  const authorId = post.author.id;
  const mutable = authorId && post.author.role === "member";
  const bannable = authorId && post.author.role !== "admin" && queue.admin;
  return (
    <article
      className="cm-card cm-queue-card"
      data-escalated={reports?.escalated || undefined}
    >
      <div className="cm-flags">
        {item.kind === "held" ? (
          <span className="cm-flag">Waiting for approval</span>
        ) : (
          <span className="cm-flag" data-tone="removed">
            {reports?.count === 1 ? "1 report" : `${reports?.count} reports`}
          </span>
        )}
        {reports?.escalated && <span className="cm-flag">Sent to admins</span>}
        {post.removed && post.removed.kind !== "held" && (
          <span className="cm-flag">
            {post.removed.kind === "hidden" ? "Hidden" : "Deleted"}
          </span>
        )}
      </div>
      <p className="cm-muted cm-small">
        {post.reply ? "A reply" : "A post"} by{" "}
        <span className="cm-strong">{post.author.name}</span>
        {isSampleData(authorId) && <SampleBadge />} in{" "}
        {post.space.emoji ? `${post.space.emoji} ` : ""}
        {post.space.name} · <When at={post.createdAt} />
      </p>
      {post.title && <p className="cm-strong">{post.title}</p>}
      {excerpt && <p className="cm-queue-excerpt">{excerpt}</p>}
      {reports && (
        <div className="cm-queue-reports">
          <ul className="cm-small">
            {reports.reasons.map((each) => (
              <li key={each.reason}>
                {communityReportReasonLabels[each.reason]}
                {each.count > 1 ? ` (${each.count})` : ""}
              </li>
            ))}
          </ul>
          {reports.notes.length > 0 && (
            <ul className="cm-queue-notes">
              {reports.notes.map((note, index) => (
                // Notes have no ids of their own and never reorder.
                // biome-ignore lint/suspicious/noArrayIndexKey: as above
                <li key={index}>“{note}”</li>
              ))}
            </ul>
          )}
          <p className="cm-muted cm-small">
            First reported <When at={reports.firstAt} />
          </p>
        </div>
      )}
      <div className="cm-actions-row">
        <SiteLink href={post.href} className="cm-action">
          Open
        </SiteLink>
        {item.kind === "held" ? (
          <ApprovalButtons postId={post.id} />
        ) : (
          <>
            <button
              type="button"
              className="cm-action"
              disabled={act.isPending}
              onClick={() => act.mutate("dismiss")}
            >
              {resolutionLabels.dismiss}
            </button>
            {!post.removed && (
              <button
                type="button"
                className="cm-action"
                disabled={act.isPending}
                onClick={() => act.mutate("hide")}
              >
                {resolutionLabels.hide}
              </button>
            )}
            {post.removed?.kind !== "deleted" && (
              <ConfirmButton
                label={resolutionLabels.delete}
                question="Delete it? Moderators can restore it for 30 days."
                disabled={act.isPending}
                onConfirm={() => act.mutate("delete")}
              />
            )}
          </>
        )}
        {mutable && (
          <MuteButton
            userId={authorId}
            name={post.author.name}
            spaces={queue.spaces}
            everywhere={queue.everywhere}
            space={
              queue.spaces.some((each) => each.id === post.space.id)
                ? post.space.id
                : undefined
            }
          />
        )}
        {bannable && <BanButton userId={authorId} name={post.author.name} />}
      </div>
      {act.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(act.error)}
        </p>
      )}
    </article>
  );
}

/** A request to join, with its answers, to let in or turn down. */
function JoinRequestCard({ request }: { request: JoinRequest }) {
  const client = useQueryClient();
  const decide = useMutation({
    mutationFn: (action: JoinDecision) => decideJoin(request.id, action),
    onSuccess: () => void refreshCommunity(client),
  });
  const { person, space } = request;
  return (
    <article className="cm-card cm-queue-card">
      <p className="cm-muted cm-small">
        <AuthorName author={person} /> asked to join{" "}
        {space
          ? `${space.emoji ? `${space.emoji} ` : ""}${space.name}`
          : "the community"}{" "}
        · <When at={request.createdAt} />
      </p>
      {request.answers.length > 0 && (
        <dl className="cm-join-answers">
          {request.answers.map((each, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: labels can repeat, and the answers never change once asked
            <div key={index}>
              <dt className="cm-small cm-muted">{each.label}</dt>
              <dd>{each.answer}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="cm-actions-row">
        <button
          type="button"
          className="cm-action"
          disabled={decide.isPending}
          onClick={() => decide.mutate("approve")}
        >
          Approve
        </button>
        <ConfirmButton
          label="Decline"
          question={`Decline ${person.name}? They're told, and can ask again in a week.`}
          disabled={decide.isPending}
          onConfirm={() => decide.mutate("decline")}
        />
      </div>
      {decide.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(decide.error)}
        </p>
      )}
    </article>
  );
}

function JoinRequests({ joins }: { joins: JoinRequest[] }) {
  if (!joins.length) return null;
  return (
    <section className="cm-replies-section" aria-labelledby="cm-joins">
      <h2 id="cm-joins" className="cm-section-title">
        Asking to join
      </h2>
      <ul className="cm-list">
        {joins.map((request) => (
          <li key={request.id}>
            <JoinRequestCard request={request} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A reported direct message, the messages around it, and what to do. */
function MessageReportCard({
  item,
  queue,
}: {
  item: DirectMessageReportItem;
  queue: CommunityQueue;
}) {
  const client = useQueryClient();
  const act = useMutation({
    mutationFn: (action: "dismiss" | "remove") =>
      resolveMessageReport(item.id, action),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: messagesKey });
      void refreshCommunity(client);
    },
  });
  return (
    <article className="cm-card cm-queue-card">
      <div className="cm-flags">
        <span className="cm-flag" data-tone="removed">
          {communityReportReasonLabels[item.reason]}
        </span>
      </div>
      <p className="cm-muted cm-small">
        A message from <span className="cm-strong">{item.sender.name}</span> to{" "}
        <span className="cm-strong">{item.reporter.name}</span>, who reported it
        · <When at={item.createdAt} />
      </p>
      <ol
        className="cm-excerpt"
        aria-label="The reported message and those around it"
      >
        {item.excerpt.map((message) => (
          <li key={message.id} data-reported={message.reported || undefined}>
            <span className="cm-strong">{message.name}</span>{" "}
            <span className="cm-muted cm-small">
              <When at={message.createdAt} />
            </span>
            {message.reported && <span className="cm-sr"> (reported)</span>}
            <p className="cm-excerpt-body">{message.body}</p>
          </li>
        ))}
      </ol>
      {item.note && <p className="cm-queue-notes">“{item.note}”</p>}
      <div className="cm-actions-row">
        <button
          type="button"
          className="cm-action"
          disabled={act.isPending}
          onClick={() => act.mutate("dismiss")}
        >
          {resolutionLabels.dismiss}
        </button>
        <ConfirmButton
          label="Remove"
          question="Remove the message? Both people see it was removed."
          disabled={act.isPending}
          onConfirm={() => act.mutate("remove")}
        />
        <MuteButton
          userId={item.sender.id}
          name={item.sender.name}
          spaces={[]}
          everywhere={queue.everywhere}
        />
        {queue.admin && (
          <BanButton userId={item.sender.id} name={item.sender.name} />
        )}
      </div>
      {act.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(act.error)}
        </p>
      )}
    </article>
  );
}

function MessageReports({
  reports,
  queue,
}: {
  reports: DirectMessageReportItem[];
  queue: CommunityQueue;
}) {
  if (!reports.length) return null;
  return (
    <section
      className="cm-replies-section"
      aria-labelledby="cm-messages-reported"
    >
      <h2 id="cm-messages-reported" className="cm-section-title">
        Reported messages
      </h2>
      <p className="cm-muted cm-small">
        Direct messages a member reported, with the few around each. Nothing
        else in their conversations is shown to anyone.
      </p>
      <ul className="cm-list">
        {reports.map((item) => (
          <li key={item.id}>
            <MessageReportCard item={item} queue={queue} />
          </li>
        ))}
      </ul>
    </section>
  );
}
function Mutes({ mutes }: { mutes: CommunityQueue["mutes"] }) {
  const client = useQueryClient();
  const lift = useMutation({
    mutationFn: (id: string) => unmuteMember(id),
    onSuccess: () => void refreshCommunity(client),
  });
  if (!mutes.length) return null;
  return (
    <section className="cm-replies-section" aria-labelledby="cm-mutes">
      <h2 id="cm-mutes" className="cm-section-title">
        Muted
      </h2>
      <ul className="cm-list">
        {mutes.map((mute) => (
          <li key={mute.id} className="cm-card cm-mute">
            <p>
              <span className="cm-strong">{mute.name}</span>{" "}
              <span className="cm-muted cm-small">
                in {mute.space ? mute.space.name : "every space"}
                {mute.until ? (
                  <>
                    {" "}
                    until{" "}
                    {new Date(mute.until).toLocaleDateString(undefined, {
                      day: "numeric",
                      month: "short",
                    })}
                  </>
                ) : (
                  " until unmuted"
                )}
              </span>
            </p>
            {mute.reason && <p className="cm-small">{mute.reason}</p>}
            <button
              type="button"
              className="cm-action"
              disabled={lift.isPending}
              onClick={() => lift.mutate(mute.id)}
            >
              Unmute
            </button>
          </li>
        ))}
      </ul>
      {lift.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(lift.error)}
        </p>
      )}
    </section>
  );
}

/**
 * For admins: pairs who reacted to each other's posts often enough, both
 * ways, in the last week to look like they're trading points. Dismissing
 * a pair keeps it off the list for a week; points are corrected in Admin
 * → Community → Levels.
 */
function Rings() {
  const client = useQueryClient();
  const flags = useQuery(pointFlagsOptions);
  const dismiss = useMutation({
    mutationFn: ({ a, b }: { a: string; b: string }) =>
      adminPoints.dismissFlag(a, b),
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: pointFlagsOptions.queryKey }),
  });
  const list = flags.data?.flags ?? [];
  if (!list.length) return null;
  return (
    <section className="cm-replies-section" aria-labelledby="cm-rings">
      <h2 id="cm-rings" className="cm-section-title">
        Possible reaction rings
      </h2>
      <p className="cm-muted cm-small">
        Pairs who reacted to each other's posts {pointRingMin} times or more
        each way in the last {pointRingDays} days. Their points still count;
        correct them in Admin → Community → Levels if they're trading reactions.
      </p>
      <ul className="cm-list">
        {list.map((flag) => (
          <li key={`${flag.a.id}:${flag.b.id}`} className="cm-card cm-ring">
            <p>
              <span className="cm-strong">{flag.a.name}</span> and{" "}
              <span className="cm-strong">{flag.b.name}</span>
            </p>
            <p className="cm-small cm-muted">
              {flag.aToB} one way, {flag.bToA} the other
            </p>
            <span className="cm-actions">
              <a className="cm-action" href="/admin/community#levels">
                Correct points
              </a>
              <button
                type="button"
                className="cm-action"
                disabled={dismiss.isPending}
                onClick={() => dismiss.mutate({ a: flag.a.id, b: flag.b.id })}
              >
                Looks fine
              </button>
            </span>
          </li>
        ))}
      </ul>
      {dismiss.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(dismiss.error)}
        </p>
      )}
    </section>
  );
}

export function ModerationView({ base }: { base: string }) {
  const queue = useQuery(moderationOptions);
  // Reported messages are for admins and moderators of every space.
  const messageReports = useQuery({
    ...messageReportsOptions,
    enabled: !!queue.data?.everywhere,
  });
  const crumbs = (
    <nav className="cm-crumbs" aria-label="Breadcrumb">
      <SiteLink href={communityHref.home(base)}>Community</SiteLink>
      <span aria-hidden="true">/</span>
      <span>Moderation</span>
    </nav>
  );
  if (queue.isPending)
    return (
      <div className="cm-thread">
        {crumbs}
        <div className="cm-card cm-skeleton cm-skeleton-tall" aria-busy="true">
          <span className="cm-sr">Loading the queue</span>
        </div>
      </div>
    );
  if (queue.isError)
    return (
      <div className="cm-thread">
        {crumbs}
        <div className="cm-empty" role="alert">
          <p>{problemOf(queue.error)}</p>
        </div>
      </div>
    );
  const { items, joins, mutes } = queue.data;
  const held = items.filter((item) => item.kind === "held");
  const reported = items.filter((item) => item.kind === "report");
  const messages = messageReports.data ?? [];
  return (
    <div className="cm-thread">
      {crumbs}
      <header className="cm-space-head">
        <h1 className="cm-space-title">Moderation</h1>
        <p className="cm-muted cm-small">
          Reports, posts waiting for approval and requests to join in the spaces
          you moderate. Reporters and authors hear what happened in the bell,
          never from whom.
        </p>
      </header>
      <JoinRequests joins={joins} />
      {items.length === 0 ? (
        joins.length === 0 &&
        messages.length === 0 && (
          <div className="cm-empty">
            <p>
              Nothing waiting. Reports, held posts, requests to join and
              reported messages show up here.
            </p>
          </div>
        )
      ) : (
        <>
          {reported.length > 0 && (
            <section
              className="cm-replies-section"
              aria-labelledby="cm-reported"
            >
              <h2 id="cm-reported" className="cm-section-title">
                Reported
              </h2>
              <ul className="cm-list">
                {reported.map((item) => (
                  <li key={item.post.id}>
                    <QueueCard item={item} queue={queue.data} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {held.length > 0 && (
            <section className="cm-replies-section" aria-labelledby="cm-held">
              <h2 id="cm-held" className="cm-section-title">
                Waiting for approval
              </h2>
              <ul className="cm-list">
                {held.map((item) => (
                  <li key={item.post.id}>
                    <QueueCard item={item} queue={queue.data} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <MessageReports reports={messages} queue={queue.data} />
      {messageReports.isError && (
        <p role="alert" className="cm-problem">
          {problemOf(messageReports.error)}
        </p>
      )}
      <Mutes mutes={mutes} />
      {queue.data.admin && <Rings />}
    </div>
  );
}
