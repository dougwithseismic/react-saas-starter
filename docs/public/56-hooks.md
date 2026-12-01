---
title: "Hooks: run your code when things happen"
summary: Register your own typed functions for sign-ups, payments, form answers and 17 more events in one file. They run after the change is saved, are retried for about a day, and every run is in Admin → Developers. Guards can turn away a sign-up or a new organisation.
section: Operate
updated: 2026-12-01
---

Hooks are for the code only your business needs: a welcome email from your own template, a row in your CRM when a customer first pays, a lead tagged when a form comes in. You write a function, register it for an event in one file, and the app runs it every time that thing happens. It runs after the change is saved, is retried for about a day if it fails, and every run is in **Admin → Developers**.

::video{demo="hooks" title="Hooks"}

## Write your first hook

Your code lives in `apps/server/src/app/`. Starter updates never change that folder beyond its example file, so you can pull new releases without conflicts in your code. Open `apps/server/src/app/index.ts`:

```ts
import { defineApp, type Hook } from "../modules/hooks/index.js";

export const welcomeEmail: Hook<"user.signed_up"> = async ({ user }, ctx) => {
  await ctx.email.send("your-loops-template-id", user.email, { name: user.name });
};

export default defineApp({
  hooks: {
    "user.signed_up": [welcomeEmail],
  },
});
```

The event's name autocompletes, and the payload is typed from it, so `user.email` is checked as you write. Restart the server, sign up, and the run shows in **Admin → Developers**.

The example file ships with four real examples, each switched off: a welcome email on sign-up, a Slack message on the first payment, tagging whoever sends a form in Loops, and a guard that lets only listed email domains sign up. Uncomment one at the bottom of the file and set the environment variable it names.

Give each hook a name: a named function as above, or `{ name: "crm", timeoutMs: 10_000, run }`. The name is how Admin → Developers lists it and how a retry finds it again.

## What a hook gets

The payload is the event's, and the second argument has what most hooks need:

| | |
| --- | --- |
| `ctx.db` | The app's database (Drizzle), to read or write your own tables |
| `ctx.logger` | A logger tagged with the hook and the event |
| `ctx.email.send(template, to, data)` | A Loops transactional email, sent once even if the hook is retried |
| `ctx.track(event, properties, userId)` | An event in the app's own analytics |
| `ctx.entitlements(organizationId)` | An organisation's plan's features and limits |
| `ctx.event` | `id`, `name`, `occurredAt`, `attempt`, and `test` for a test event |
| `ctx.signal` | Aborted when the hook's time is up; pass it to `fetch` and stop when it fires |

## The events

| Event | Sent when |
| --- | --- |
| `user.signed_up` | An account is created, by any sign-in method |
| `user.email_verified` | Someone opens the verification link in their email |
| `organization.created` | Someone creates an organisation |
| `member.joined` | Someone accepts an invitation to an organisation |
| `subscription.started` | Stripe confirms a subscription that puts an organisation on a paid plan |
| `subscription.changed` | Stripe confirms a change of paid plan or of seats |
| `subscription.cancelled` | Stripe ends a subscription, or it lapses, and the organisation is on Free again |
| `payment.first` | An organisation's first paid invoice above zero, once per organisation |
| `invoice.paid` | Stripe reports an invoice paid |
| `payment.failed` | Stripe reports a failed payment for an invoice |
| `order.paid` | Stripe confirms a store checkout's payment, once per order, including one that settles days later |
| `order.refunded` | Stripe reports a refund or a lost chargeback on a paid store order, each time the amount changes |
| `form.submitted` | Someone sends one of your forms and it isn't spam, or you restore an answer the spam filter caught |
| `enquiry.received` | The contact form sends an enquiry |
| `affiliate.approved` | An admin approves an affiliate application |
| `experiment.finished` | A test is completed, with or without a winner |
| `page.published` | A page is published, by an admin, a schedule or an agent |
| `course.enrolled` | Someone first opens a lesson of a course they may take |
| `lesson.completed` | Someone finishes a lesson for the first time |
| `course.completed` | Someone finishes the last lesson of a course for the first time |

Payment, subscription and order events come only from Stripe's webhook, never from the browser. Six of these events can also go to a webhook; see [Webhooks and alerts](/docs/webhooks-and-alerts). **Admin → Developers** lists every event with a sample payload, and so does `pnpm hooks:fire --list`.

## When a hook fails

A hook never slows down or breaks what the person is doing. The event is saved with the change (a sign-up, a payment) and the hook runs moments later in the background. If the change fails or rolls back, the event is never saved and no hook runs.

A hook that throws, or runs past its time limit (30 seconds unless you set `timeoutMs`, up to 5 minutes), is tried 8 times in all, waiting 1 minute, 5 minutes, 30 minutes, 2 hours, 5 hours, 8 hours and 10 hours: about a day, the same as webhooks. Then it's marked **Failed**.

Because of retries, a hook can run more than once for the same event. Use `ctx.event.id` to skip work you've already done, for example as the idempotency key you send to another service. A time limit stops the waiting, not your code: a hook that ignores `ctx.signal` keeps going, and its retry can start while it's still running, so pass the signal to `fetch` and anything else that takes one. With more than one server running, each hook runs for each event once at a time.

## Watch the runs

**Admin → Developers** lists every hook by event, with its time limit, its last run and how many failed in the last 7 days. **Runs** lists the latest, newest first, as **Running**, **Succeeded**, **Waiting**, **Retrying** or **Failed**; filter them by event or status.

Open a run to see the payload and every attempt, newest first, with how long it took, its error and the top of the stack. **Retry now** runs a failed run again straight away. **Send a test event** sends an event's sample payload to its hooks, marked **Test**, and tries it once.

Only admins see payloads and errors, retry runs and send tests. Viewers see the hooks and runs. Runs and events are kept for 30 days.

## Guards: say no before it happens

A guard runs before something is saved and can turn it away. There are two:

- `beforeSignUp({ email, name, ip, country })`, before any new account, by any sign-in method;
- `beforeOrganizationCreate({ name, userId })`, before a new organisation.

Return `{ allow: true }`, or `{ allow: false, message }` to refuse. The person sees your message as it is. Someone signing up with Google, GitHub or single sign-on is sent back to the sign-in page, which says that account can't sign up here.

```ts
import { defineApp, type Guard } from "../modules/hooks/index.js";

const workEmailsOnly: Guard<"beforeSignUp"> = ({ email }) =>
  email.endsWith("@acme.com")
    ? { allow: true }
    : { allow: false, message: "Sign-up is open to Acme staff only." };

export default defineApp({ guards: { beforeSignUp: workEmailsOnly } });
```

A guard has 5 seconds. If it throws or takes longer, the answer is no, with "Sign-up is paused, try again shortly": a broken gate stays shut. The real error is in **Admin → Developers → Guards**, with each guard's refusals and failures for the last 7 days. An admin creating a user from the admin panel skips the guard.

## Try it on your machine

Run an event's hooks against your local database, in the foreground:

```bash
pnpm hooks:fire user.signed_up
```

It sends the event's sample payload, or your own with `--payload answer.json`, prints how each hook went, and marks the run as a test in Admin → Developers.

In your own tests, `fireAppEvent` runs a hook without a server and records the emails it would send:

```ts
import { fireAppEvent } from "../modules/hooks/index.js";
import app from "./index.js";

const fired = await fireAppEvent(app, "user.signed_up", {
  user: { id: "u_1", email: "ada@example.com", name: "Ada", emailVerified: false, createdAt: new Date().toISOString() },
});
// fired.emails, fired.tracked and fired.results say what happened.
```

Pass `{ db }` for a hook that reads the database. Coding agents can read the events, the hooks and their runs through three read-only tools: `list_app_events`, `list_hooks` and `hook_runs`; see [Agents and the API](/docs/agents-and-the-api).
