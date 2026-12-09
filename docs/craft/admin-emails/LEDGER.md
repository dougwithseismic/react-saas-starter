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
| F8 | 1 | 2 | editor, top bar | The subject and preview-text fields overflow the 51 px bar (subject at −3 px, preview bottom at 53 px, the 30 px fields overlap at gap-0.5, the subject's focus ring is clipped); at 800 the saved-state and preview icons sit on top of the field values | r0/editor-800.png, r0/topbar-1440.png | 3 | local | fixed r1; reopened r3 (see below) |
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
| F21 | 1 | 3 | editor, right panel with nothing chosen | Nothing says how to change words: the hint says "…to style it" and only empty blocks say "Double-click to write" | r1/critic-a/editor-click-1440.png | 2 | component | fixed r1 (hint), r3 (Words box grows to its text: D18) |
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
| F44 | lead, production (demo viewer) | 3 | list, row click | Clicking the Reset password row wrote something to the OS clipboard as it opened the editor | lead's report 2026-12-09 | 3 | local | declined: not reproduced (D19) |
| F45 | r3 critic-b | 3 | top bar, subject save | A failed subject or preview save still says Saved; reloading gives no warning and the typed text is lost (the waiting change is dropped before the save) | r3/critic-b/subj-long-failed-1440.png | 4 | local | fixed r4: D20 |
| F46 | r3 critic-b | 3 | list search (shared `ListSearch`) | A trailing space makes the list navigate to the same address every 250 ms (35 session requests in 10 s; a 429 replaced the admin with "Too many requests"); Pages too | r3/critic-b/pane-429-error.jpg | 4 | component | fixed r4: D21 |
| F47 | r3 critic-b | 3 | Styles, Logo width | Typing a number does nothing: each keystroke is checked against 24–240 alone, so "6" of "60" is refused | r3/critic-b (measured) | 3 | local | fixed r4: D22 |
| F48 | r3 critic-b | 3 | Styles, invalid values | An invalid font name gets no mark; with it or an empty social link, Save styles dims while the footer says "Saving changes every email" (an invalid hex is the shared HexRow's, as in Pages) | r3/critic-b/styles-font-bad-alone-1440-panel.png, styles-social-bad-1440-panel.png | 3 | local | fixed r4: D23 |
| F49 | r3 critic-b | 3 | phone Styles sheet (shared editor) | With a dropdown open, Escape closes the whole sheet and leaves the dropdown floating over the canvas | r3/critic-b/phone-styles-esc1-375.png | 2 | component | fixed r4: D24 |
| F50 | r3 critic-b | 3 | History dialog, panel sheets | Focus falls to the page when they close | r3/critic-b (activeElement) | 2 | component | fixed r5 (D29) |
| F51 | r3 critic-b | 3 | Styles font rows (shared `StyleListRow`) | A real font name crushes the row's label to "H."; a long one pushes past the panel edge | r3/critic-b/styles-font-realistic-1440-panel.png | 3 | component | fixed r4: D25 |
| F52 | r3 critic-b | 3 | list, folded groups | Folded groups open again after Back while the old scroll returns; while searching, the group headings stay tab stops announced "expanded" that do nothing | r3/critic-b/back-before-1440.png, back-after-1440.png | 2 | local | fixed r5 (D30) |
| F53 | r3 critic-b | 3 | editor, Back to emails | Returns to plain /admin/email, dropping the list's view, search and layout | r3/critic-b (URLs) | 2 | local | fixed r5 (D31) |
| F54 | r3 critic-b | 3 | list search | Pasting more than 200 characters empties the field (the URL drops q) | r3/critic-b/search-210-1440.png | 2 | component | fixed r4: D21 |
| F55 | r3 critic-b | 3 | editor load | The size check renders an empty design first: 400 "The design has no root." and a console error on every open | r3/critic-b (network) | 2 | local | fixed r4: D26 |
| F8 | r3 critic-a | 4 | top bar, subject and preview | Reopened: the inputs are still 30px inside 24px rows; the focused subject's box is cut off at the window's top and the two overlap by 4px | r3/critic-a/topbar-subject-focus-visible.png | 3 | local | fixed r6 (D32) |
| F56 | r3 critic-a | 2 | canvas toolbar, 375 | Contents 432px in a 359px toolbar: Layer actions and Style sit past the edge with no sign it scrolls | r3/critic-a/toolbar-compare-375.png | 3 | component | yours to call: D28 |
| F57 | r3 critic-a | 5 | canvas toolbar | Two dividers 20px apart after Images off: the view toggles end in their own and the shared toolbar adds one | r3/critic-a/toolbar-compare-1440.png | 2 | local | fixed r4: D27 |
| F58 | r3 critic-a | 5 | right panel, In use | "The original" starts at x1245, off the shared value column at x1295 | r3/critic-a/probe/eright.json | 2 | local | fixed r6 (D33) |
| F59 | r3 critic-a | 5 | Styles intro, panel help text | The intro is 12px/19.2 in 3 lines where Pages' is 11px snug in 2, so Colours starts 46px lower; help paragraphs 19.2px leading against Pages' 18 | r3/critic-a/styles-top-compare-1440.png | 2 | local | fixed r6 (D34) |
| F60 | r3 critic-a | 5 | Styles, Social links | A section-weight heading 5px out of line and without a rule; Pages marks sub-labels with the label style | r3/critic-a/styles-lower-1440.png | 2 | local | fixed r6 (D35) |
| F61 | r3 critic-a | 5 | Styles, Buttons → Shape | The control starts at x66, a second value column; Pages stacks a wide control under its label | r3/critic-a/probe/estyles.json | 2 | local | fixed r6 (D35) |
| F62 | r3 critic-a | 4 | list, row ⋯ | Hidden until hover on desktop: a blank 40px column with a rule; the grid, a phone and Pages show ⋯ at rest | r3/critic-a/list-1440.png | 2 | local | fixed r6 (D36) |
| F63 | r3 critic-a | 2 | top bar, icon order | Email: Preview, History, Share, Inbox preview; Pages: History, Compare, Preview | r3/critic-a/probe/eeditor.json | 2 | component | declined (D38) |
| F64 | r3 critic-a | 5 | list, sending notice | 16px above and 8px below, so it reads as part of the table | r3/critic-a/list-1440.png | 1 | local | fixed r6 (D37) |
| F65 | r7 critic-a | 3 | Layers, keyboard | Enter on a layer that isn't selected does nothing: the editor's shortcut takes Enter as "select child" before the row's own click | r7/critic-a (report) | 3 | component | fixed r7 (D39) |
| F66 | r7 critic-a | 3 | Open Styles | The button goes as Styles opens beside the canvas, and the focus falls to the page | r7/critic-a (report) | 2 | local | fixed r7 (D40) |
| F67 | r7 critic-a | 3 | phone Style sheet | With a block selected the sheet focuses its first button, Delete; a second Enter deletes the block (a regression from D29) | r7/critic-a (report) | 4 | component | fixed r7 (D41) |
| F68 | r7 critic-a | 3 | Styles footer and links | Save, Discard and Remove link drop the focus to the page | r7/critic-a (report) | 2 | local | fixed r7 (D42) |
| F69 | r7 critic-a | 3 | fields | The focus on the list search and the subject rows is near invisible (the shared Input's border token is out of scope) | r7/critic-a/list-search-sheet.png | 2 | local | yours to call (D47) |
| F70 | r7 critic-a | 3 | list rows | A focused row is a 1.15:1 tint; the grid's cards have an inset ring | r7/critic-a/list-row-sheet.png | 2 | local | fixed r8 (D48) |
| F71 | r7 critic-a | 3 | Layers | Hide and Lock are tab stops on every layer | r7/critic-a (report) | 1 | component | declined (D45) |
| F72 | r7 critic-a | 3 | logo picker | Escape shuts it and the focus falls to the page | r7/critic-a (report) | 2 | component | fixed r7 (D42) |
| F73 | r7 critic-a | 3 | Styles, Add a link | At 1440 the button scrolls in under the 116px sticky footer (clearance 96px), and the new row isn't focused | r7/critic-a/styles-addlink-under-footer-1440-pane.png | 2 | local | fixed r7 (D42) |
| F74 | r7 critic-a | 3 | subject and preview text | Enter or Escape blurs to the page, where Backspace then deletes the selected block | r7/critic-a (report) | 3 | local | fixed r7 (D43) |
| F75 | r7 critic-a | 3 | Back to emails | The list comes back with the focus on the page, not the email just left | r7/critic-a (report) | 2 | local | fixed r7 (D44) |
| F76 | r7 critic-a | 3 | canvas, tab panels | Dead tab stops: the email's {{url}} link in the canvas, inactive tab panels | r7/critic-a (report) | 1 | component | declined (D45) |
| F77 | r7 critic-b | 4 | top bar, Discard | "Discard changes" with its words is 136px and squeezes the saved state to "S" at 1440, 1280 and 1024 | r7/critic-b/ed1280-topbar.png | 3 | local | fixed r7 (D46) |
| F78 | r7 critic-b | 4 | grid card ⋯ | The chip's radius is an undefined token (0) and its fill near transparent | r7/critic-b/grid-menu-z.png | 2 | component | fixed r8 (D49) |
| F79 | r7 critic-b | 4 | toolbar tabs | The selected tab's count has the same fill as the tab | r7/critic-b/heading-1440.png | 2 | local | fixed r8 (D50) |
| F80 | r7 critic-b | 5 | Styles, Address | The label centres on the textarea instead of sitting over it as Shape now does | r7/critic-b/st-bottom.png | 2 | local | fixed r8 (D51) |
| F81 | r7 critic-b | 5 | top bar labels | Subject and Preview labels sit 2.5px above their values' baseline | r7/critic-b/ed-topbar-mid.png | 1 | local | fixed r8 (D51) |
| F82 | r7 critic-b | 5 | list, 375 | Rows start at x10, the group heading's words at x30 | r7/critic-b/list-375-probe.json | 1 | local | declined (D45) |
| F83 | r7 critic-b | 5 | grid render crop | A render's crop slices a line of text | r7/critic-b/grid-slice-z.png | 1 | component | declined (D45) |
| F84 | r7 critic-b | 4 | phone sheet Done | Translucent over the email (2.15:1) and 24px | r7/critic-b (report) | 2 | component | fixed r7 (D41) |
| F85 | r7 critic-b | 4 | Styles footer | Save styles is a 24px small button | r7/critic-b/st-bottom.png | 1 | local | declined (D52) |
| F86 | r7 critic-b | 5 | grid card | A long name's ellipsis is set in the monospace detail face | r7/critic-b/grid-ellipsis-z.png | 1 | component | fixed r8 (D49) |
