# Craft: Admin → Emails

Status: Stopped (the cap), 2026-12-09
Rounds: 8 of 8     Stopped: the cap (r8 closed rungs 3–5 as found; F69 yours to call)

## What's in

- Kind: wave of three screens (a list, an editor, a panel inside it)
- Where:
  - the emails list at `/admin/email`, in rows and in the grid (`?layout=grid`), and its views
    (`?view=account|newsletter|campaigns|automations|templates`);
  - an account email open in the editor at `/admin/email/templates/<kind>` (Reset password is
    the one captured: `/admin/email/templates/resetPassword`);
  - the Styles tab inside an email's editor (`?tab=styles`).
- Parts:
  - list page → toolbar (title, count, search, list/grid, New) → stream tabs → notices (sending
    alert, "all off" lines) → table (group heading rows with name, count and what the group is;
    email rows with name, second line, goes to, status, last sent, ⋯) or grid (group sections,
    cards with a live render, name, goes to, status, ⋯);
  - editor → top bar (Back, Insert, subject and preview text, saved state, preview, history,
    share, inbox preview, Send me a test, Publish) → left panel (Layers, Insert, Styles, Checks)
    → canvas (frame label, the email, floating toolbar) → right panel (nothing chosen: Account
    email, Sending, Look);
  - Styles tab → intro → Colours, Fonts, Logo, Buttons, Footer, Social links → Save styles.
- Files it may touch:
  - `apps/web/src/features/email/admin/**` (the list);
  - `apps/web/src/features/email-editor/**` (the editor's email mode, account kind, styles);
  - shared components only where the fix is theirs, checked on two or three other screens:
    `apps/web/src/features/admin/list.tsx`, `apps/web/src/features/admin/pages-grid.tsx`,
    `apps/web/src/features/newsletter/admin/shared.tsx`;
  - `packages/contracts/src/email-list.ts` for the group lines and the list's words;
  - the e2e and unit specs that pin what changes;
  - `docs/handbook/12-email.md`, `docs/prds/146-build-emails-like-pages.md`, this folder.

## What's out

- The admin shell (sidebar, top bar), the page editor's own panels and canvas, the admin's colour
  tokens (the table head's #666 on #111 is the admin's, shared with every list).
- The email itself as it is drawn (`packages/emails`), and the server.
- The Share button's slot in the editor's top bar and admin headers (share-148b adds it).
- New capability of any kind: see PARKED.md.

## Who and what for

| Task | Who | Starts at | Done when |
| --- | --- | --- | --- |
| Change the words of the password reset email | An admin who has never opened Emails, on a laptop | `/admin/email` | The new words are published and the list shows it edited |
| Make every email use a different accent colour | The same admin | `/admin/email` | Styles are saved and the canvas shows the new colour |
| Find out which emails are on and why the rest aren't | The same admin, also on a phone | `/admin/email` | They can say, for each group, what it is and whether it sends |

## The bar

- Reference: Admin → Pages (`/admin/pages`) and the page editor (`/admin/pages/<id>/edit`), the
  product's best screens. Captures in the evidence folder, `ref/`.
- The system: the admin's tokens in `packages/ui` (13px text, 30px controls, 8px radius, 10px
  cell padding), the shared `Table`, `ClickableRow`, `ListToolbar`, `GridSection`, `GridCard`,
  `Badge`, `Alert`, `PanelSection`, `PropertyRow`.
- The owner's words (2026-12-09): no settings-like screens; every email opens as itself; groups
  say what each one is; no sample email; "let's think about this from a /craft point of view".
- Keep:
  - one list on the Pages table and grid, grouped by stream, whole rows opening the email;
  - the group lines the owner asked for (`emailListStreamLabels`), said in full somewhere at
    every width;
  - account emails opening on the canvas as themselves, Styles inside every email's editor, no
    sample, no Design button;
  - the grid's live renders.

## How to look at it

- Run: `.claude/launch.json` in the worktree, `craft146-api` on 4433 and `craft146-web` on 4432,
  database `_craft146_dev` on the local Postgres (5433).
- Widths: 1440, 800 (where the group line truncated), 375.
- Capture (evidence folder `EV=out/craft/admin-emails` in the main checkout, outside git):
  - list: `node $SK/capture.mjs http://localhost:4432/admin/email --cookie better-auth.session_token=$TOK --out $EV/r<n> --name list --root main --widths 1440,800,375 --tab 30 --stress --full`
  - grid: `… /admin/email?layout=grid --name grid --root main --widths 1440,375 --wait 2500`
  - editor: `… /admin/email/templates/resetPassword --name editor --widths 1440,800,375 --wait 3000 --tab 25`
  - styles: `… /admin/email/templates/resetPassword?tab=styles --name styles --widths 1440,375 --wait 3000 --tab 40 --stress`
- Test data and sign-in: a local test admin (credentials in `$EV/test-admin.env`, session token
  in `$EV/cookie.env`), two newsletter posts, two campaigns, a saved template and the site
  template, made through the local API. Email isn't set up, so account mail and the recipes are
  off and the newsletter holds to the test list: the state a new buyer meets first.

## Ship rights

None. Rounds are commits on `craft/admin-emails`; one PR at the end. The lead session merges and
deploys (brief from the lead session, 2026-12-09).
