# Decisions: Admin → Emails

## D1 (r1) The list's title stays hidden on a phone
Why: Admin → Pages hides it the same way at 375 (`titleOnPhones={false}`); the admin's top bar
already says "Emails". Matching the bar beats a one-off.
Evidence: r0/list-375.png, ref/pages-375.png.
Revisit if: Pages shows its title on a phone.

## D2 (r1) The canvas frame label keeps its width ("720")
Why: the page editor's frame label shows the frame's width the same way; the email editor sits on
its canvas.
Evidence: r0/editor-1440.png, ref/page-editor-1440.png.
Revisit if: the page editor drops the width from its label.

## D3 (r1) The subject and preview text leave the top bar below 1024, and the block is narrower
Was: in the bar from 768, `w-[min(460px,38vw)]`. Now: from 1024 (`lg`), `w-[min(460px,29vw)]`;
below that the envelope button opens them. Why: at 800 the bar's right-hand group sat on the
field values, and at 1024–1279 the shared saved status cut to "Sa…". The right-hand group needs
about 337 px (432 px with the test button's words), so the middle must be at most vw−714 below
1280 and vw−904 from it; 29vw is 297 px at 1024 and 371 px at 1280.
Evidence: r0/editor-800.png; scratch/topbar-1024.png, topbar-1280.png (no cut text in the bar).
Revisit if: the top bar's right-hand group gains or loses a control.

## D4 (r1) "Send me a test" is an icon below 1280
Was: always its words. Now: the words show from 1280; below, the icon with the words as its
accessible name and tooltip. Why: the same room problem as D3; the page editor's bar keeps its
secondary actions to icons at these widths.
Revisit if: the bar is rebuilt.

## D5 (r1) Why a group is off sits under its heading, not in notices above the list
Was: the sending warning plus one "all off" notice per stream, stacked above Account emails.
Now: the warning names the streams it holds back ("Newsletter, campaign and automation emails…";
the stream's own name in a single view), and each group's off reason is a line under its heading
("Each one is off: …."), in rows and the grid. Why: three notices pushed the first row to y=423
at 1024×768, and the warning sat over a group it doesn't govern.
Evidence: r0/list-1440.png against r1/list-1440.png.

## D6 (r1) The account email editor says it's off, and blocks the test while it is
Was: "Sends: The template it came with", and a test button that fails. Now: "Off: …" under the
Account email section with the list's own reason, and "Send me a test" disabled with that reason,
through the spec's existing `testBlocked`. Why: completes a state the list already shows from
the same data; no new status, no new control. Critic B called saying "Off" in the editor a new
status; it isn't: it is the list's state, shown where the email is.

## D7 (r1) No hint on the list that styles live in each email's editor
Why: Admin → Pages works the same way (site styles are the page editor's Styles tab), admin
search's "Email styles" goes straight to Styles, and the owner rejected a separate styles screen.
A notice on the list would add a line every visit for a one-time question.
Revisit if: a newcomer test still can't find Styles after the editor's own "Look → Open Styles".

## D8 (r1) The header keeps the total of every email in a view
Why: Admin → Pages shows its total the same way; the chosen tab shows the view's count.

## D9 (r1) Words
- "The template it came with" → "The original"; "Sends" → "In use" (the list's "Templates" are
  something else).
- Badges "Starter" → "Built in", "Saved" → "Your team's"; Last sent of an unedited template
  "Built in" → "Never".
- Checks: "Ready to go" → "Nothing to fix"; the line → "Checked as you build, and again when you
  publish or send."
- Styles: "Otherwise" → "Backup"; "Site's" → "Use site's styles"; accent hint → "Buttons, and
  links where it's dark enough to read"; logo "Your site's name" → "None: shows your site's name";
  footer status → "Following your site's styles." until first saved.
- Footer help: the unsubscribe link and postal address are said to be marketing email's only.
- Account Sending: From "EMAIL_FROM" (with the domain when one is set), "Set where the server
  runs, not in Newsletter → Sending."
- The empty right panel: "…to style it; double-click its words to change them." (shared with the
  page editor, true there too).
- The top bar's status reads "Styles not saved" while Styles has changes.
