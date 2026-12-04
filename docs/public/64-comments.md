---
title: Comments on lessons and posts
summary: Let members ask questions and say what helped under your course lessons and newsletter posts, with replies, hearts, a pinned comment and a teacher's or author's mark, and moderate them all from one queue in Admin → Comments.
section: Growth
covers-screens: /admin/comments
covers-settings: comment, comment-email
covers-tools: list_comments, comment_moderation_queue, moderate_comment, summarise_feedback
covers-api: Comments
sources: apps/server/src/modules/comments/**, packages/contracts/src/comments.ts, apps/server/src/modules/agent-tools/comment-tools.ts, apps/web/src/features/comments/**
---

Members can comment under your course lessons and your newsletter posts on the site: ask a question, say what helped, answer each other and heart the comments that helped them. You moderate every comment in one place, **Admin → Comments**. These aren't the notes your team pins to blocks in the page editor, which visitors never see: those are in [Comments and presence](/docs/comments-and-presence).

## What members see

Under each lesson, and each post shown on the web, a **Comments** section shows how many there are and the thread: the pinned comment first, then the rest oldest first, each with its replies under it. Replies go one level deep, so a reply to a reply joins the same thread. Comments from the lesson's teachers are marked **Teacher**, and from the post's authors **Author**. Each comment has a heart for "helpful" with its real count. Members heart other people's comments, never their own. A page shows the first 200 comments.

Members write in a small editor with bold, italic, links, code and lists, but no headings or images, up to 4,000 characters. They can:

- **Edit** their own comment for 15 minutes after posting it. An edited comment is marked "edited".
- **Delete** their own. A deleted comment that has replies keeps its place and reads "Deleted. Its replies stay below."
- **Report** someone else's, choosing **Spam or a scam**, **Harassment or hate**, **Off topic for this space** or **Something else**, with an optional note. It goes to your queue, and you never see who reported it.

A comment that waits for approval shows only to the person who wrote it, marked **Waiting for approval**, with "Only you can see it until it's approved."

### Who can comment

- **On a lesson**: whoever can open the lesson. A lesson that hasn't opened for someone yet keeps its comments closed too: "This lesson's comments open with the lesson." On a free preview lesson, visitors read the comments, and writing needs the course.
- **On a post**: anyone signed in, or only members on a paid plan if you choose. Anyone, signed in or not, reads a published post's comments.
- Everyone needs a confirmed email address. Read-only accounts read comments but can't write, and a member who is muted or banned can't comment.

Someone who can't write sees why in place of the comment box, such as "Sign in to comment." with a **Sign in** link, or "Comments here are for members on a paid plan."

A post's comments come with its page, as someone signed out would read them, with commenters' display names only, so readers and search engines see them. A lesson's comments load in the browser, only for people who can open the lesson.

## Set it up

Comments are on to start with. To change how they work, go to **Admin → Comments** and choose **Settings**.

Under **Who comments**:

- **Comments on lessons and posts** turns comments on or off across the site.
- **On posts** chooses **Anyone signed in** or **Members on a paid plan**. On lessons, it's always whoever can open the lesson.

Under **Moderation**:

- **Hold a member's first comment for approval**: on to start with. A member's comment waits until they have one published.
- **Blocked words**: a comment with one of these, as a whole word, waits for approval. Up to 200 words of up to 60 characters each. Press Enter or type a comma after each one.
- **Hold links from accounts younger than**: a comment with a link waits when its author's account is younger than this many days. 7 to start with, up to 365. 0 never holds a comment for its links.
- **Slow down busy commenters**: the most comments one member posts in a number of minutes. 5 comments in 10 minutes to start with, up to 100 comments and up to 1,440 minutes. Admins, teachers and authors aren't limited.

Choose **Save**, or **Undo changes** to go back to what's saved.

Each course and each post has its own switch too:

- a course's **Details** tab in **Admin → Courses** has **Comments on its lessons**;
- a post's **Settings** panel in the newsletter editor has **Comments**, for a post shown on the web.

Turning comments off, for the site or for one course or post, hides the section from members and deletes nothing. Admins still see what was left there.

## Moderate comments

**Admin → Comments** has three views: **Queue**, **All** and **Settings**. While comments wait, the admin menu shows how many beside **Comments**.

A comment waits for approval when:

- it's a member's first, and **Hold a member's first comment for approval** is on;
- it has a blocked word in it;
- it has a link, and its author's account is younger than the days you set.

Admins, and the lesson's teachers or the post's authors, never wait. Editing a published comment to add a blocked word, or a link from a new account, sends it back for approval. Each held comment also sends admins the alert **A comment is waiting for approval** (see [Webhooks and alerts](/docs/webhooks-and-alerts)).

### The queue

**Queue** lists held and reported comments, longest waiting first, and says how many of each wait. Each comment shows who wrote it with their email, when, where it is (a link that opens the lesson or post at the comment), why it was held, and its reports' reasons and notes. Act with its buttons, or focus a comment and press a key:

| Key | Button | What happens |
| --- | --- | --- |
| A | **Approve** | A held comment is published. |
| H | **Hide** or **Show** | It's hidden from everyone but its author and admins, or shown again. |
| L | **Leave it up** | A reported comment stays up and its reports are closed. |
| P | **Pin** or **Unpin** | A published comment, not a reply, goes to the top of its lesson or post, in place of any pinned before. |
| D | **Delete** | After asking, it's deleted: nobody sees it again, its author included. Its replies stay, under "Deleted". |

**J** and **K** move to the next and previous comment. Hiding or deleting a comment closes its reports too.

**Mute** stops a member writing **For a day**, **For a week** or **For good**, and **Unmute** lifts it. It's the [community's](/docs/the-community#moderation) own mute, across the whole site: a muted member can't comment, post, reply or react anywhere until it ends. You can't mute yourself or an admin.

### Every comment

**All** lists every comment, newest first. Filter by state (**Every state**, **Reported**, **Waiting for approval**, **Published**, **Hidden** or **Deleted**), by **Lessons** or **Posts**, and search for words in a comment or its author's name or email. The view, filters and search stay in the address, so a view can be bookmarked or shared.

### On the page

You can also moderate where the comment is. On a lesson or post, an admin sees held and hidden comments, marked as such, with **Approve**, **Hide** or **Show**, and **Pin** or **Unpin** under each.

Every action, mute and change to the settings is in the audit log. Viewers open Admin → Comments and can't change anything.

## Emails about comments

- A reply to a member's comment emails them, with who replied and on which lesson or post in the subject.
- A comment on a lesson someone teaches, or a post they wrote, emails them the same way.

Each email has the start of the comment and a **Reply** button that opens it on the page. Nobody is emailed about their own comment, and only someone who can still read the lesson or post gets one. A held comment is emailed about once it's approved.

Members choose what they get in members' home (see [Members' home](/docs/members-home)), on its **Comments** card: **When someone replies to my comment**, and, for your authors and teachers and for admins, **When someone comments on a lesson I teach or a post I wrote**. Both are on to start with. The first is the same setting as the community's **When someone replies to your post or quotes you**, so changing one changes the other.

## When it isn't set up

Comment emails go out the way the newsletter does. Until its sending is set up (see [Set up sending](/docs/the-newsletter#set-up-sending)), no comment emails go out, and the **Comments** card in members' home says "This site doesn't send email yet, so these wait until it does." Once sending works, comments from the last two days that weren't emailed go out; older ones don't.

## Good to know

- A hidden field catches form-filling bots: a comment that fills it in is dropped without saying so.
- Besides your own limit, the server lets each member make at most 30 comments, edits and deletions and 300 hearts in 10 minutes, and 20 reports an hour.
- Hearting counts as joining in, so only someone who can write there can heart. Taking a heart back always works.
- Read-only accounts, such as the demo login, see real members by their initials, without a photo or profile link, and what they wrote as "Hidden in the demo".
- Every route is in the **Comments** area of the API reference (see [The API reference](/docs/agents-and-the-api#the-api-reference)): reading a lesson's or post's comments as the visitor may, writing, editing, deleting, hearting and reporting as a member, a member's comment emails, and Admin → Comments' list, settings, actions and mutes, which need an admin (viewers can read them).

## Agents

An [agent connected to your site](/docs/agents-and-the-api) can help you keep up with comments. It never comments as anyone, and every tool here is for admins. It can:

- list comments on lessons and posts, newest first, 50 at a time, filtered like **All** (`list_comments`): who wrote each, with their name and email, where, its words, its state and why it's held, and any open reports with their reasons and notes, never who reported;
- read the queue (`comment_moderation_queue`): held and reported comments, longest waiting first, with how many of each wait;
- act on one comment as you would in the queue (`moderate_comment`): approve, hide or show, delete, leave it up, pin or unpin. It's off until an admin turns it on in **Admin → Agents**, and each action is in the audit log like yours;
- read what members said about one lesson or post (`summarise_feedback`): its published comments from the last 90 days (or up to 365), up to 200, most hearted first, marked when they ask something or come from its teacher or author. It's the material for updating the lesson or post, or writing its FAQ.
