---
title: Organisations, members and roles
summary: How organisations, invitations and member roles work, how the app-wide admin, viewer and content editor roles differ, and the rules that stop a team losing its owner.
section: Accounts and teams
covers-features: organisations, organisation-settings
covers-screens: /organisation, /organisation/members, /invitations/$invitationId, /admin/users
covers-api: Organisations, Organization
covers-env: DEMO_EMAIL, DEMO_PASSWORD
sources: apps/server/src/modules/organizations/**, packages/contracts/src/organizations.ts, apps/web/src/features/organisations/**, apps/web/src/features/admin/users.tsx
---

Every account works inside an organisation. Owners and admins invite people by email or link and give each member a role. Billing and the affiliate programme hang off organisations, so a plan belongs to the team, not to one person. Separately, any user can be an app admin, which opens the admin panel.

::video{demo="organisations" title="Organisations and roles"}

## Organisations

Users create organisations during onboarding or from the organisation switcher in the sidebar. Each sign-in lands in an organisation: a new session picks the user's earliest membership if none is active. The switcher moves between them, creates new ones, and lists invitations waiting for the user with Join and Decline. The dashboard shows the same invitations.

Organisation settings, at `/organisation`, are always about the organisation you're in. The top shows its logo, name, plan and member count, then a tab for each part, each with its own address:

| Tab | Address | Who sees it |
| --- | --- | --- |
| General | `/organisation` | everyone: logo, name and address, leaving, transferring ownership and deleting; owners also export the organisation's records (members, invitations, subscription and invoices, and the audit log on plans that have it) as a zip, secrets left out |
| Members | `/organisation/members` | everyone; owners and admins invite, change roles and remove people |
| Billing | `/organisation/billing` | owners and admins |
| Single sign-on | `/organisation/sso` | owners |
| Audit log | `/organisation/audit` | owners and admins |

::video{demo="organisation-settings" title="Organisation settings"}

Plain members see General and Members read-only. Adding `?organisationId=` to any of these addresses switches to that organisation first, so a link can point straight at a team. Links to the old addresses, `/organisations?organisationId=…` and `/organisations/<id>/billing`, `/sso` or `/audit`, still work and land on the matching tab. Someone who isn't in the organisation sees "You're not in that organisation".

Owners and admins upload a logo (PNG, JPEG, WebP, GIF or AVIF up to 900 KB). The server stores it as a small square image in the same storage as uploaded media. In production that means `MEDIA_DIR` on a persistent volume or a bucket (`S3_BUCKET` with its endpoint and keys); until one is set, uploads are refused and organisations show their initials.

An organisation with an open subscription can't be deleted. The owner sees "Cancel this organisation's subscription in billing before deleting it." Cancel in billing first, then delete. Deleting asks for the organisation's name to be typed.

## Member roles

| Role | Can do |
| --- | --- |
| Owner | Everything, including billing and deleting the organisation |
| Admin | Invite and manage members, change billing, see invoices |
| Member | Use the organisation, see its plan, limits and any failed payment |

Only owners and admins change an organisation's plan or see its invoices. The server checks this on every request, not only the web app.

> An organisation always keeps at least one owner. The database refuses to remove or demote the final owner, and a user who is the only owner of an organisation can't delete their account.

## Invitations

Owners and admins invite people from Members. Paste any number of addresses, separated by commas, spaces or new lines, pick a role and send. Addresses already in the organisation or already invited are skipped, and any invitation that can't be sent, for example past the plan's seats, is listed with its reason and left in the field to try again. With email set up (`RESEND_API_KEY` and `EMAIL_FROM`, see [Email](/docs/email)), the invitation arrives by email. Without it, the invitation is still created and owners and admins copy its link from Pending invitations and share it themselves. The link has the form `https://<your domain>/invitations/<id>`. Pending invitations can also be resent or revoked there.

The invitee signs in, or signs up, and accepts or rejects the invitation at that address, or from the organisation switcher. Accepting needs a verified email, so someone who registered an address they don't own can't join a team through it. During onboarding, a pending invitation shows up as the first choice on the workspace step.

## App admins, viewers and content editors

Separate from organisation roles, every user has an app-wide role:

| App role | What it opens |
| --- | --- |
| `user` | The product. This is the default. |
| `admin` | The admin panel at `/admin`, with full control. |
| `viewer` | The admin panel, read-only. A viewer can look at everything an admin sees and change nothing, including their own account. |
| `content-editor` | Admin's Pages and Media, to change the words and pictures on pages and upload pictures. No layout, styles, where links go, code, settings or users. They publish only if an admin turns on Can publish for them, and then only pages an admin published before. |

The first admin is set in the database, because no sign-up or profile request can set a role:

```sql
UPDATE "user" SET role = 'admin' WHERE email = 'owner@example.com';
```

After that, admins change other users' roles in Admin → Users, where Content editor comes with its Can publish switch. Admins can't change their own role, so the last admin can't lock everyone out. See [Run it locally](/docs/run-it-locally) and [Deploy to Railway](/docs/deploy-to-railway) for where to run the SQL.

The viewer role suits a public demo. Make a demo account a viewer, then set `DEMO_EMAIL` and `DEMO_PASSWORD` on the server, and the sign-in page shows a "Sign in to the demo" button. It only appears while that account's role is `viewer`, so pointing it at an admin shows nothing. Viewers can sign in, sign out and switch organisation, but can't turn on two-factor or add a passkey, so one visitor can't lock the others out.

## Acting on users

From Admin → Users an admin can:

- **Impersonate** a user to see what they see, for up to 60 minutes, after giving a reason. A banner shows who and how long is left, with "Stop impersonating". Admins can't be impersonated, and while impersonating you can't change how that person signs in, delete their account or an organisation, or touch billing and payouts.
- **Ban** a user for 1, 7 or 30 days or until lifted. Banning ends their sessions, and their sign-in is refused with "This account is suspended."
- **Sign out everywhere**, or end one session.

Every one of these is written to the audit log. See [The admin panel](/docs/the-admin-panel).

## Authorise on the server

When you add your own features, check membership and roles on the server. Hiding a button in the web app is not access control. The starter's billing routes are the model: any member reads the plan, only owners and admins change it, non-members get 403 and signed-out requests get 401.
