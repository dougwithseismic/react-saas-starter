# Ledger: Admin → Emails

Evidence is in `out/craft/admin-emails/` in the main checkout (outside git), by round.

| ID | Round | Rung | Where | Finding | Evidence | Sev | Level | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F1 | 1 | 2 | list, above the table | Three notices stack above the list (the newsletter's "Emails can only go to your test list" warning, then two "all off" lines). The warning sits over Account emails, which it doesn't govern, and at 1024×768 the first row starts at y=423 | r0/list-1440.png, r0/list-1440.json | 3 | local | fixed r1 |
| F2 | 1 | 2 | list, group heading | The group's line (what the group is, the owner's words) truncates between 768 and about 1100 px ("…buys. O…" at 800); the grid's section line truncates the same way | r0/list-800.png, r0/grid-1440.png | 3 | local | fixed r1 |
| F3 | 1 | 3 | list, "all off" line | "Automations: all off for now. The recipe is off": singular reason for three recipes | r0/list-1440.png | 2 | local | fixed r1 |
| F4 | 1 | 3 | list, "all off" line | "Email isn't set up (add RESEND_API_KEY and EMAIL_FROM)" ends without a full stop after "for now." | r0/list-1440.png | 1 | local | fixed r1 |
| F5 | 1 | 3 | list, email rows | The row's second line and "Goes to" truncate with no way to read the rest (8 cut at 800, 17 at 375; "A new member, or one changing thei…" at 1440) | r0/list-800.json, r0/list-1440.png | 2 | local | fixed r2: D16 (r1 was partly) |
| F6 | 1 | 3 | grid, card renders | Every live render is drawn in the email's dark scheme (navy) because the frame inherits the admin's dark colour scheme; the editor's Desktop view of the same email is light, so the grid shows a different email from the one that opens | r0/grid-1440.png vs r0/editor-1440.png | 3 | local | fixed r1 |
| F7 | 1 | 2 | list at 375 | The page title is hidden and only the count "32" shows | r0/list-375.png, ref/pages-375.png | 1 | n/a | won't fix: D1 |
| F8 | 1 | 2 | editor, top bar | The subject and preview-text fields overflow the 51 px bar (subject at −3 px, preview bottom at 53 px, the 30 px fields overlap at gap-0.5, the subject's focus ring is clipped); at 800 the saved-state and preview icons sit on top of the field values | r0/editor-800.png, r0/topbar-1440.png | 3 | local | fixed r1 |
| F9 | 1 | 3 | editor, right panel (nothing chosen) | An account email's "Sending" says From "<site> (choose a sending domain in Sending)" and "Set in Newsletter → Sending.", the newsletter's sender; account mail goes from EMAIL_FROM | r0/editor-1440.png, `email-editor.tsx` `from` | 4 | local | fixed r1 |
| F10 | 1 | 5 | editor, frame label | The frame label reads "720" | r0/editor-1440.png, ref/page-editor-1440.png | 1 | n/a | won't fix: D2 |
| F11 | 1 | 5 | Styles tab | Three left edges for labels: colour rows at ~96, font rows at ~57, property rows at ~32 | r0/styles-1440.png | 2 | local | won't fix: D17 |
| F12 | 1 | 3 | editor, right panel | "Look … Open Styles" stays on the right while the Styles tab is already open | r0/styles-1440.png | 1 | local | fixed r2 |
| F13 | 1 | 4 | Styles tab, footer | The sticky "Save styles" footer covers the end of Social links; a dimmed Save button with "Saved." under it | r0/styles-1440.png | 2 | local | fixed r2: D11 |
| F14 | 1 | 3 | Styles at 375 | The tab walk reaches 16 controls behind the bottom sheet | r0/styles-375.json | 2 | component | fixed r2 |
| F15 | 1 | 4 | editor at 375 | Fields are 12 px on a phone (iOS zooms on focus); touch targets under 44 px | r0/editor-375.json | 2 | token | out of scope: the admin's control tokens |
| F16 | 1 | 5 | list, table head; New button | #666 on #111 (3.29) and #fff on #0099ff (3.0) | r0/list-1440.json | 2 | token | out of scope: the admin's colour tokens |
| F17 | 1 | 3 | account email, designed | A designed account email has no "Or open this link" fallback (preview html 11202 chars, no fallback) while the template in code has one; publishing a design drops it | POST `/api/admin/email/templates/resetPassword/design/preview` | 3 | n/a | out of scope: packages/emails and the tree converter |
| F18 | 1 | 3 | editor at 800 and 375 | A page error: "This library called use() to suspend…" | r0/editor-800 capture log | 2 | local | fixed r2 |
| F19 | 1 | 3 | list, view tabs | In any view both "All" and that view are marked current (both filled, both `aria-current="page"`); on a phone only "All" looks chosen because the real tab is scrolled off and "Campa…" is cut | r1/critic-a/now-auto-1440.png, now-auto-375.png | 3 | local | fixed r2 (r1 was partly: the phone strip scrolled 43px of 281) |
| F20 | 1 | 3 | editor canvas | `{{siteName}}` shows as raw braces in the body while `{{name}}` is a chip: the chip pattern only matched lower-case names | r1/critic-a/now-editor-1440.png | 3 | local | fixed r1 (body); the subject is a plain field: won't fix, chips there would add behaviour |
| F21 | 1 | 3 | editor, right panel with nothing chosen | Nothing says how to change words: the hint says "…to style it" and only empty blocks say "Double-click to write" | r1/critic-a/editor-click-1440.png | 2 | component | fixed r1 (hint); the inspector's 3-line Words box is the site kit's field: open for rung 4 |
| F22 | 1 | 3 | account editor, right panel and top bar | The list says Off with its reason; the editor never does, and "Send me a test" is enabled and fails with "Email isn't set up" | r1/critic-a/now-editor-1440.png, r1/critic-b/checks-1440.png | 3 | local | fixed r1: D6 |
| F23 | 1 | 1 | list, task 2 | No sign on the list that every email's colours are under Styles in any email | r1/critic-a/search-colour-1440.png | 2 | n/a | won't fix: D7 |
| F24 | 1 | 3 | Styles, hex fields | A typed hex does nothing until Enter or blur; the swatch, canvas and Save stay as they were | r1/critic-a/styles-accent-1440.png | 2 | component | fixed r1 |
| F25 | 1 | 3 | top bar with Styles changed | The top bar says "Saved" while the Styles footer says the changes aren't saved | r1/critic-a/styles-accent3-1440.png, r1/critic-b/styles-dirty-1440.png | 3 | component | fixed r1 |
| F26 | 1 | 3 | list, sending banner | On All the banner names the streams it governs; in a single view it went back to "Emails can only go to your test list", which reads as every email | r1/critic-a/now-auto-1440.png, r0/list-1440.png | 2 | local | fixed r1; the env-var wording of the account reason is the server's catalog: out of scope |
| F27 | 1 | 1 | list, Weekly report row | Opens a settings page in Automations, not the email on a canvas | r1/critic-a/click-weekly-1440.png | 2 | n/a | parked: P2 |
| F28 | 1 | 3 | account editor, Sending | From cut to "The EMAIL_FROM ad…" above a paragraph repeating it | r1/critic-a/now-editor-1440.png | 2 | local | fixed r1 |
| F29 | 1 | 3 | list header in a view | "Emails 32" above 3 rows | r1/critic-a/now-auto-1440.png | 1 | n/a | won't fix: D8 |
| F30 | 1 | 3 | list, Newsletter line | Mentions welcome emails while none are listed | r1/critic-a/now-list-375-p0.png | 1 | n/a | won't fix: the line says what the group holds, true once any exist |
| F31 | 1 | 4 | Publish, Save styles | Disabled primary buttons look nearly the same as enabled ones | r1/critic-a/savefooter-states.png | 2 | component | out of scope: the shared Button's disabled state (50% opacity) is the admin's token |
| F32 | 1 | 3 | Styles footer | "Site's" isn't a verb | r1/critic-b/styles-dirty-1440.png | 2 | local | fixed r2 (r1 was partly: clipped at 1440) |
| F33 | 1 | 2 | grid at 375, group headings | The group name truncates to "A…" and its line to "Sent by the product when someone does so…" | r1/critic-b/grid-375.png | 3 | component | fixed r1 |
| F34 | 1 | 3 | Insert → Footer, footer inspector | Claims the unsubscribe link and postal address on an account email, which has neither | r1/critic-b/insert-crop.png, footer-sel-crop.png | 2 | local | fixed r1 |
| F35 | 1 | 3 | account editor | "Template" means the email's original words here and the starting points on the list | r0/editor-1440.png, r1/critic-b/list-bottom-1440.png | 2 | local | fixed r1 |
| F36 | 1 | 3 | list, Templates rows | Badge "Starter" and "Built in" under Last sent say one thing twice; "Saved" is a third use of the word | r1/critic-b/list-bottom-1440.png | 2 | local | fixed r1 |
| F37 | 1 | 3 | across list and editor | The Sending page has five names | r0/list-1440.png, r1/critic-b/checks-1440.png | 1 | local | fixed r1 in the editor and Styles; the banner's body is the server's: out of scope |
| F38 | 1 | 3 | Styles labels | "Otherwise", the font hint, "Buttons, and links where it reads", logo "Your site's name" | r1/critic-b/accent-open-crop.png | 2 | local | fixed r1 |
| F39 | 1 | 3 | Checks tab | "Ready to go" and "Checked as you build, as it's checked again before it's sent." | r1/critic-b/checks-1440.png | 2 | local | fixed r1 |
| F40 | r1 verify | 3 | Styles footer, unsaved | The footer row is wider than the panel: "Use site's s" and the message cut off (scrollWidth 295 in 259) | r1/verify/dirty-1440.png | 3 | local | fixed r2: D13 |
| F41 | r1 verify | 3 | top bar, 1440 | The preview text is cut off with ~165px of empty bar beside it (whole in r0) | r1/editor-1440.png | 2 | local | fixed r2: D14 |
| F42 | r1 verify | 2 | list, 800 | "Goes to" narrowed (176 → 169) and cut short recipients that fitted in r0; a team template's unwrapped "Edited 48 minutes ago" widened Last sent | r1/list-800.png | 2 | local | fixed r2: D15 |
| F43 | r1 verify | 3 | Styles, accent hint | A stray comma: "Buttons, and links where…" | r1/verify/hex-1440.png | 1 | local | fixed r2 |
