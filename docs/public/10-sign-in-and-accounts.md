---
title: Sign-in and accounts
summary: The sign-in methods your users get, how two-factor and passkeys work, what the account page offers, and the settings that switch each method on.
section: Accounts and teams
covers-features: sign-in
covers-screens: /sign-in, /sign-up, /two-factor, /account, /dashboard, /forgot-password, /reset-password
covers-tools: get_my_account
covers-api: Default, Magic-link, Passkey, Two-factor, Multi-session, Account
covers-env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, APP_NAME, PWNED_PASSWORD_CHECK
sources: apps/server/src/modules/auth/**, apps/server/src/modules/account/**, apps/server/src/modules/data-export/**, packages/contracts/src/auth.ts, apps/web/src/features/auth/**, apps/web/src/features/account/**, apps/web/src/features/onboarding/**, packages/emails/src/templates/reset-password.tsx
---

Your users sign up with an email and password, then sign in by password, emailed link, passkey, Google or GitHub. They can add two-factor, keep several accounts signed in on one browser, and manage everything from the account page. Better Auth handles all of it; the starter never writes its own password or cookie code.

::video{demo="sign-in" title="Sign-in and accounts"}

## Sign-in methods

The sign-in page shows only the methods this deployment has switched on. It's at `/sign-in`, and sign-up at `/sign-up`; `/login` and `/signup`, the addresses people and password managers often try, go there for good, with the rest of the address kept.

| Method | Needs | Notes |
| --- | --- | --- |
| Email and password | Nothing | Passwords need at least 12 characters. The sign-up form shows how many are still needed. |
| Emailed link | Email set up: `RESEND_API_KEY` and `EMAIL_FROM` ([Email](/docs/email)) | The link works once, for 5 minutes, and creates the account if there isn't one. |
| Passkey | Nothing | Bound to the host in `APP_ORIGIN`. Browsers that support it offer saved passkeys in the email field. |
| Google | `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` | Register the callback URL with Google. |
| GitHub | `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` | Register the callback URL with GitHub. |

The callback URL for Google and GitHub is `https://<your domain>/api/auth/callback/<provider>`, where the provider is `google` or `github`. A provider appears only when both its id and secret are set.

The page marks the method each person used last with a "Last used" badge. Signing in with Google or GitHub whose verified email matches an existing, verified account links to that account rather than creating a second one.

## Two-factor and passkeys

A user turns on two-factor from Account → Security with their password. They scan a QR code in an authenticator app, confirm a code and save ten backup codes. From then on, signing in with email and password asks for a six-digit code. "Trust this browser for 30 days" is on by default. Ten failed codes lock the second factor for 15 minutes.

Two-factor applies to email and password sign-in only. Emailed links, passkeys and social sign-in don't ask for it, and an account with no password can't turn it on. `APP_NAME` is the name authenticator apps and passkey prompts show (default "WithSeismic Starter").

> Changing your domain orphans the passkeys people added on the old one. Settle on your domain before you launch.

## The account page

Account (`/account`) has these tabs:

- **Profile**: name, email (verify or change it) and account deletion.
- **Orders**: the store orders the user has placed, with tracking and downloads. A line ticked at checkout as an order bump is marked **Added at checkout**. An order on a payment plan shows how many payments are paid, and **Pay it now** when one is due.
- **Security**: password, or "email me a link to set one" for accounts without one; two-factor; passkeys (add, rename, remove); connected Google and GitHub accounts.
- **Sessions**: the accounts signed in on this browser (switch, sign out, add another, up to five) and the devices signed in to this account (revoke one or all others).
- **Tokens**: personal access tokens for connecting agents (see [Agents and the API](/docs/agents-and-the-api)).
- **Privacy**: "Download my data". It builds a zip of everything held about the user (profile, sign-ins and devices, organisations, consents, affiliate records, orders, analytics, support chats) as JSON and CSV, with passwords, tokens and other secrets left out and nothing about anyone else. Records kept under their email address (newsletter, forms, orders placed without signing in) are included once they've verified it. It builds in the background, shows a link when it's ready (and emails one when email is set up), and is deleted after 24 hours. Up to three a day.

Account deletion is refused while the user is the only owner of any organisation, so no organisation is left without an owner. A deleted account leaves every [automation](/docs/automations#automations-for-people) it was going through, and the record of what they sent it and its tags go too; an unsubscribe from automation emails is kept, so the address stays unsubscribed. Their [support chats](/docs/support-chat#your-support-data) stay for your team's figures, without their name, address, words or files.

## Sign-up, onboarding and the dashboard

Sign-up asks for a name, work email and password, then sends the user to onboarding: a few words about them, a workspace (accept a pending invitation, continue in an existing organisation or create one), invite up to five teammates, done. Each step has its own address, so refreshing or going back keeps the place. Someone signing up from the community's join button skips it and lands straight in the community; onboarding waits until they open the app.

Someone signing up from a pricing card or a paywall to buy a plan sees that plan named on the sign-up page, then only the workspace step, then checkout. Onboarding's other steps wait until later.

The dashboard then shows a getting-started checklist (verify email, workspace, invite, secure the account, and a plan when billing is on), which the user can hide, **What you can do here**, a member's home with the community, courses, purchases and account, each a link, and cards for their team, plan and security. On the starter's own demo, a small card offers the code to anyone who wants it for their own product. The note for developers about where your product goes shows only to admins and in development.

## Verification and password reset

Sign-in doesn't need a verified email. With the verification template configured, sign-up sends a verification email, and following the link verifies and signs in. A failed email never fails sign-up. Accepting an organisation invitation does need a verified email.

Password reset starts at `/forgot-password` and needs the reset template. Both emails, and their templates, are covered in [Email](/docs/email).

### Reset a forgotten password

1. On the sign-in page, the user chooses **Forgot password?** beside **Password**. It opens **Reset your password** at `/forgot-password`, with the email they typed already filled in.
2. They enter their account's email and choose **Send reset link**. The page says **Check your inbox**, and that the link expires in an hour, whether or not an account has that address, so nobody can use it to find out who has an account. It offers **Resend email** after 30 seconds, **Use a different email**, and a button to open Gmail, Outlook, Yahoo Mail or iCloud Mail when the address is on one of them.
3. The email's **Choose a new password** button opens **Choose a new password** at `/reset-password`.
4. They type a **New password** of at least 12 characters and choose **Save new password**. The breach check below applies here too.
5. The page says **Password updated**. **Sign in** takes them to the sign-in page: resetting doesn't sign anyone in.

A reset link works once, for an hour. A used, expired or broken link opens **This reset link is invalid or expired.** with **Get a new reset link**, which goes back to `/forgot-password`.

Resetting a password doesn't sign out the browsers already signed in to the account. To sign them out, the user revokes them in **Account → Sessions**.

The same link sets a first password for an account that signs in with Google, GitHub, a passkey or an emailed link. Those users can ask for one at `/forgot-password`, or with **Email me a link to set a password** in **Account → Security**.

Until email is set up, the page still says **Check your inbox**, but nothing is sent.

## Security defaults

- **Breach check.** In production, a new password that appears in a known breach is refused. Only the first five characters of its hash leave the server. Set `PWNED_PASSWORD_CHECK=off` to skip it, or `on` to use it outside production.
- **Rate limits** on the auth endpoints, stored in the database.
- **Secure cookies** in production. Sessions aren't cached in a cookie, so a role change applies on the next request.

To require a verified email before anyone can sign in, the setting is Better Auth's `requireEmailVerification`. Set up email first ([Email](/docs/email)), or nobody can sign in.

## Agents

Through [agents and the API](/docs/agents-and-the-api), a signed-in user's agent can read their own account (`get_my_account`): their name, email and whether it's verified, their role, the organisation they're working in, and the name and address of every organisation they belong to. It only reads, and only the account it's signed in as.
