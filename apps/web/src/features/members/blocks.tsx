/*
 * Members' home's blocks (PRD 101, part A), by the names pages store
 * (siteBlockNames in packages/contracts). The Members' home page lays them
 * out once; each fills in from the signed-in member's own home and leaves
 * itself out when it has nothing to show. A signed-out visitor sees the
 * welcome's sign-in prompt. In the editor they show a sample member.
 */
import {
  type CourseCard,
  coursePath,
  formatPrice,
  type MemberCourse,
  type MembersHome,
  membersHomeEmpty,
  newsletterPath,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { ArrowRight, CircleCheck, FileDown, Mail, Play } from "lucide-react";
import { useHydrated } from "../../lib/ssr";
import { overviewOptions } from "../community/queries";
import { clock } from "../courses/offer";
import { EText, SiteLink } from "../site/kit/editable";
import { MediaImg } from "../site/kit/media";
import { defineBlock } from "../site/kit/ui";
import {
  formatWhen,
  MembersNote,
  MembersSection,
  Progress,
  useMembersHome,
} from "./shared";

// --- Welcome -----------------------------------------------------------------

type WelcomeProps = {
  greeting?: string;
  signedOutHeading?: string;
  signedOutText?: string;
  /** "Open the app", for members who also use the product. */
  appLink?: boolean;
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/**
 * The community (PRD 102), at whatever address it has, once the member can
 * read one of its spaces: never a link to an empty or locked community.
 * Asked in the browser, like the community's own block.
 */
function CommunityLink() {
  const hydrated = useHydrated();
  const overview = useQuery({ ...overviewOptions, enabled: hydrated });
  if (!overview.data?.spaces.some((space) => space.open)) return null;
  return <SiteLink href={overview.data.path}>Community</SiteLink>;
}

function SignedOut({ path }: { path: string }) {
  const back = encodeURIComponent(path);
  return (
    <div className="mh-signed-out">
      <EText
        path="signedOutHeading"
        as="h1"
        className="t-h3"
        placeholder="Heading for signed-out visitors"
      />
      <EText
        path="signedOutText"
        as="p"
        multiline
        className="t-body co-muted"
        placeholder="What members find here"
      />
      <div className="mh-actions">
        <a href={`/sign-in?redirect=${back}`} className="site-btn">
          Sign in
        </a>
        <a
          href={`/sign-up?redirect=${back}`}
          className="site-btn"
          data-variant="outline-dark"
        >
          Create an account
        </a>
      </div>
    </div>
  );
}

function MembersWelcomeView({ appLink = true }: WelcomeProps) {
  const shown = useMembersHome();
  const path = useRouterState({ select: (state) => state.location.pathname });
  if (shown.state === "loading")
    return (
      <MembersSection className="mh-welcome">
        <div className="mh-skeleton" aria-hidden="true" />
      </MembersSection>
    );
  if (shown.state === "signed-out")
    return (
      <MembersSection className="mh-welcome">
        <SignedOut path={path} />
      </MembersSection>
    );
  const { home } = shown;
  const name = firstName(home.member.name);
  return (
    <MembersSection className="mh-welcome">
      <div className="mh-welcome-row">
        <div className="mh-welcome-text">
          <h1 className="t-h3 mh-hello">
            <EText path="greeting" placeholder="Welcome" />
            {name && <span>, {name}</span>}
          </h1>
          <p className="t-sm co-muted mh-email">{home.member.email}</p>
        </div>
        <nav className="mh-welcome-links" aria-label="Your account">
          <CommunityLink />
          <SiteLink href="/account">Account</SiteLink>
          {appLink && <SiteLink href="/dashboard">Open the app</SiteLink>}
        </nav>
      </div>
      {shown.editing && (
        <div className="mh-editor-preview">
          <MembersNote>
            Signed-out visitors see this instead, with Sign in and Create an
            account.
          </MembersNote>
          <SignedOut path={home.path} />
        </div>
      )}
      {/* With something to offer, the Start here section says it instead. */}
      {!shown.editing && membersHomeEmpty(home) && !hasOffers(home) && (
        <p className="t-body co-muted mh-empty-line">
          Nothing here yet. What you buy, join or sign up for shows up here.
        </p>
      )}
    </MembersSection>
  );
}

export const MembersWelcome = defineBlock(MembersWelcomeView, {
  label: "Members' welcome",
  fields: [
    { type: "text", key: "greeting", label: "Greeting" },
    {
      type: "text",
      key: "signedOutHeading",
      label: "Signed-out heading",
      multiline: true,
    },
    {
      type: "text",
      key: "signedOutText",
      label: "Signed-out text",
      multiline: true,
    },
    { type: "toggle", key: "appLink", label: "Open the app", fallback: true },
  ],
});

// --- Continue ----------------------------------------------------------------

function MembersContinueView(_: { kicker?: string }) {
  const shown = useMembersHome();
  const next = shown.home?.continue;
  if (!next) return null;
  const { course, lesson, seconds } = next;
  return (
    <MembersSection className="mh-continue-section">
      <SiteLink href={lesson.path} className="mh-continue">
        <span className="mh-continue-cover">
          {course.cover ? (
            <MediaImg
              src={course.cover.src}
              alt=""
              sizes="(max-width: 810px) 100vw, 480px"
            />
          ) : null}
          <span className="mh-play" aria-hidden="true">
            <Play size={22} />
          </span>
        </span>
        <span className="mh-continue-body">
          <EText
            path="kicker"
            className="t-sm mh-kicker"
            placeholder="Pick up where you left off"
          />
          <span className="t-h4 mh-continue-title">{course.title}</span>
          <span className="t-body mh-continue-lesson">
            Lesson {lesson.number}: {lesson.title}
          </span>
          <Progress done={next.done} total={next.lessons} />
          <span className="site-btn mh-continue-btn">
            {seconds > 0 ? `Resume at ${clock(seconds)}` : "Start the lesson"}
          </span>
        </span>
      </SiteLink>
    </MembersSection>
  );
}

export const MembersContinue = defineBlock(MembersContinueView, {
  label: "Continue learning",
  fields: [{ type: "text", key: "kicker", label: "Label" }],
});

// --- Courses -----------------------------------------------------------------

function CourseRow({ course }: { course: MemberCourse }) {
  const finished = course.completedAt !== null;
  const started = course.done > 0 || finished;
  return (
    <li>
      <SiteLink href={course.resume?.path ?? course.path} className="mh-course">
        <span className="mh-course-cover">
          {course.cover ? (
            <MediaImg src={course.cover.src} alt="" sizes="96px" />
          ) : null}
        </span>
        <span className="mh-course-main">
          <span className="t-h5 mh-course-title">{course.title}</span>
          {started ? (
            <Progress done={course.done} total={course.lessons} />
          ) : (
            <span className="t-sm co-muted">
              {course.lessons} {course.lessons === 1 ? "lesson" : "lessons"}
            </span>
          )}
        </span>
        <span className="t-sm mh-course-go">
          {finished ? (
            <>
              <CircleCheck size={16} aria-hidden="true" /> Done
            </>
          ) : started ? (
            "Continue"
          ) : (
            "Start"
          )}
          <ArrowRight size={16} aria-hidden="true" />
        </span>
      </SiteLink>
    </li>
  );
}

function MembersCoursesView(_: { heading?: string; includedHeading?: string }) {
  const { home } = useMembersHome();
  if (!home || (!home.courses.length && !home.included.length)) return null;
  return (
    <MembersSection>
      {home.courses.length > 0 && (
        <div className="mh-group">
          <EText
            path="heading"
            as="h2"
            className="t-h4 mh-heading"
            placeholder="Your courses"
          />
          <ul className="mh-list">
            {home.courses.map((course) => (
              <CourseRow key={course.id} course={course} />
            ))}
          </ul>
        </div>
      )}
      {home.included.length > 0 && (
        <div className="mh-group">
          <EText
            path="includedHeading"
            as="h2"
            className="t-h4 mh-heading"
            placeholder="Included in your plan"
          />
          <ul className="mh-list">
            {home.included.map((course) => (
              <CourseRow key={course.id} course={course} />
            ))}
          </ul>
        </div>
      )}
    </MembersSection>
  );
}

export const MembersCourses = defineBlock(MembersCoursesView, {
  label: "Your courses",
  fields: [
    { type: "text", key: "heading", label: "Heading" },
    { type: "text", key: "includedHeading", label: "Included heading" },
  ],
});

// --- Downloads ---------------------------------------------------------------

function MembersDownloadsView(_: { heading?: string }) {
  const { home, editing } = useMembersHome();
  const hydrated = useHydrated();
  if (!home?.downloads.length) return null;
  return (
    <MembersSection label="heading">
      <ul className="mh-list">
        {home.downloads.map((file) => (
          <li key={`${file.from}:${file.url}`} className="mh-row">
            <span className="mh-row-icon" aria-hidden="true">
              <FileDown size={20} />
            </span>
            <span className="mh-row-main">
              <span className="mh-row-title">{file.title}</span>
              <span className="t-sm co-muted">
                {file.from === "order" && file.orderNumber !== null
                  ? `Order #${file.orderNumber}`
                  : "From a signup"}
                {file.expiresAt && hydrated
                  ? ` · Link works until ${formatWhen(file.expiresAt)}`
                  : null}
              </span>
            </span>
            <a
              href={editing ? undefined : file.url}
              className="site-btn mh-btn-sm"
              data-variant="outline-dark"
              rel="nofollow"
            >
              Download
            </a>
          </li>
        ))}
      </ul>
    </MembersSection>
  );
}

export const MembersDownloads = defineBlock(MembersDownloadsView, {
  label: "Your downloads",
  fields: [{ type: "text", key: "heading", label: "Heading" }],
});

// --- What the site offers (the empty state) ------------------------------------

function OfferCourse({ card }: { card: CourseCard }) {
  return (
    <li>
      <SiteLink href={coursePath(card.slug)} className="mh-offer">
        <span className="mh-offer-cover">
          {card.cover ? (
            <MediaImg
              src={card.cover.src}
              alt=""
              sizes="(max-width: 480px) 100vw, 33vw"
            />
          ) : null}
          <span className="co-chip mh-offer-chip">
            {card.access.free ? "Free" : "Free with email"}
          </span>
        </span>
        <span className="t-h5">{card.title}</span>
      </SiteLink>
    </li>
  );
}

/** Free courses, products or the newsletter for the Start here section. */
function hasOffers(home: MembersHome) {
  const { courses, products, newsletter } = home.offers;
  return courses.length > 0 || products.length > 0 || Boolean(newsletter);
}

function MembersOffersView(_: { heading?: string; intro?: string }) {
  const { home, editing } = useMembersHome();
  if (!home) return null;
  const { courses, products, newsletter } = home.offers;
  // Only for a member with nothing yet; the editor always shows it.
  if (!editing && !membersHomeEmpty(home)) return null;
  if (!hasOffers(home)) return null;
  return (
    <MembersSection className="mh-offers">
      {editing && (
        <MembersNote>
          Shown only to members with nothing on their home yet: free courses,
          the newsletter and products.
        </MembersNote>
      )}
      <EText
        path="heading"
        as="h2"
        className="t-h4 mh-heading"
        placeholder="Start here"
      />
      <EText
        path="intro"
        as="p"
        multiline
        className="t-body co-muted mh-intro"
        placeholder="A line on where to begin"
      />
      <ul className="mh-offers-grid">
        {courses.map((card) => (
          <OfferCourse key={card.id} card={card} />
        ))}
        {newsletter && (
          <li>
            <SiteLink href={newsletterPath} className="mh-offer mh-offer-tile">
              <span className="mh-offer-icon" aria-hidden="true">
                <Mail size={24} />
              </span>
              <span className="t-h5">Read the newsletter</span>
            </SiteLink>
          </li>
        )}
        {products.map((product) => (
          <li key={product.id}>
            <SiteLink href={product.path} className="mh-offer">
              <span className="mh-offer-cover">
                {product.image ? (
                  <MediaImg
                    src={product.image}
                    alt=""
                    sizes="(max-width: 480px) 100vw, 33vw"
                  />
                ) : null}
              </span>
              <span className="t-h5">{product.title}</span>
              {product.price !== null && (
                <span className="t-sm co-muted">
                  {formatPrice(product.price, product.currency)}
                </span>
              )}
            </SiteLink>
          </li>
        ))}
      </ul>
    </MembersSection>
  );
}

export const MembersOffers = defineBlock(MembersOffersView, {
  label: "Start here",
  fields: [
    { type: "text", key: "heading", label: "Heading" },
    { type: "text", key: "intro", label: "Intro", multiline: true },
  ],
});
