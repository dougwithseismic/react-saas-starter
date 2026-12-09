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
Width superseded in r2 by D14 (the room measured here, vw−720 and vw−910, instead of 29vw).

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

## D10 (r2) The email editors load the way the page editor does
Was: `lazyRouteComponent` placed inside `AdminGate`, which calls `use()` on the render that waits
and not on the retry; React reported "This library called use() to suspend…" on the first key
press in every email editor. Now: `React.lazy`, as `PageEditor` is. No change on screen.
Evidence: r1/editor.log (3 page errors) against r2/editor.log.

## D11 (r2) Behind a phone's panel sheet is out of the tab walk; focus clears the Styles footer
Was: Tab reached 16 controls behind the sheet, and "Add a link" took focus under the sticky Save
footer. Now: the top bar, canvas, canvas toolbar and the other panel are `inert` while a sheet is
up (the shared editor, so Pages' phone editor too); the backdrop's full-size close button is
pointer-only (the keyboard has Done and Escape); controls in Styles scroll 96px clear of the
footer as they take focus. The footer stays sticky: content scrolls out from under it.
Evidence: r0/styles-375.json (16 covered) against r2/styles-375.json.

## D12 (r2) "Open Styles" hides while Styles is open beside the canvas
From 810px, where the left panel shows beside the canvas; a phone shows one panel at a time, so
the button stays there.

## D13 (r2) The Styles footer wraps
Was: Save styles, Discard and "Use site's styles" on one row, wider than the 259px panel.
Now: the row wraps; "Use site's styles" drops to a second line when Discard shows.
Evidence: browser check at 1440, footer scrollWidth 239 = clientWidth 239.

## D14 (r2) The top bar's subject and preview take the room there is
Was: `min(460px, 29vw)`, which left about 165px empty at 1440 and cut the preview off.
Now: `min(460px, 100vw − 720px)`, and `100vw − 910px` from 1280, where the test button gets its
words; the room the actions and title take at each width.
Revisit if: share-148b's Share button widens the actions.

## D15 (r2) "Last sent" wraps below a laptop
Was: never wrapped, so one long "Edited 48 minutes ago" widened its column and squeezed "Goes to".
Now: wraps below 1024px; column widths at 800 match r0 (320/176/144/120/40).

## D16 (r2) An email's second line and its recipients show two lines before cutting off
Was: one line with a hover title, which a phone can't reach.
Now: `line-clamp-2`, title kept.

## D17 (r2) Styles keeps its three label edges (F11, won't fix)
The colour rows (chevron, swatch, label), font rows (chevron, label) and property rows (label at
the panel's inset) are `StyleListRow` and `PropertyRow` from `site-styles/styles-tab.tsx`, laid out
exactly as Pages' site Styles lays out its colours, text styles and Dark mode. One edge would mean
changing the shared rows in both editors: a redesign of the bar, not this scope.
Revisit if: Pages' Styles changes its rows.

## D18 (r3) A block's multiline words grow to fit (F21)
Was: the inspector's Words box was the shared Textarea at its 56px minimum, three lines, cutting
the paragraph off mid-line. Now: the site kit's multiline field (`site/kit/fields.tsx`) is
`field-sizing: content` up to 240px, then scrolls. Component level, so the page editor's
multiline fields (About split's Heading and Text) show whole too; checked there, nothing worse.
Browsers without `field-sizing` keep the old fixed box. Evidence: browser check, email Text block
150 of 150px shown (was 54 of 150); page About split Text 227 of 227px.

## D19 Declined: a row click writing to the clipboard (F44)
The only evidence was the browser pane's note on one synthetic click in production, as the demo
viewer: "the page wrote to the user's OS clipboard during your synthetic input". Nobody read the
clipboard, and there was no toast or prompt. Here, with every clipboard API and copy/cut event
wrapped, a real click on the Reset password row as admin and as viewer wrote nothing, and no code
path writes on a row click. The clipboard is shared by every session on the Mac. Likely a false
positive; the lead closed it as not reproduced.
Revisit if: a capture of the clipboard's contents before and after a row click shows a change.

## D20 (r4) A failed subject-line save stays waiting and says so (F45)
Was: `flush` dropped the waiting change before saving, so a failed save left the top bar at
"Saved", the leave guard had nothing to protect, and a reload lost the words.
Now: a failure puts the change back (unless it was typed over), the top bar says "Subject line
not saved" until a save goes through, leaving asks first, and the next change or Publish tries
again. Evidence: with the save answered 503 in the page, the status read "Subject line not
saved" and `beforeunload` was held; with the network back, "Saved" and no guard.
Revisit if: the envelope gets the canvas's own save states.

## D21 (r4) The list search compares trimmed and holds 200 characters (F46, F54)
Was: "reset " against the URL's "reset" scheduled the same navigation every 250 ms for as long as
the space stayed (35 session requests in 10 s; a 429 took the admin down). Pasting over 200
characters emptied the field, since the URL schema drops a longer `q`.
Now: `ListSearch` compares `value.trim()`; `maxLength={200}`. Shared, so every admin list with
`ListToolbar`, Affiliates and the support inbox get it; their URL schemas all take 200.
Evidence: a trailing space caused 0 navigations and 0 session requests in 3 s.

## D22 (r4) The logo width takes typing (F47)
Was: each keystroke was checked against 24–240 alone, so "6" of "60" was refused and the field
ignored typing. Now: `WidthField` keeps the typed text, applies a whole number in range as it's
typed, and brings anything else into range on blur or Enter (the hex field's way).
Evidence: typing 60 gave 60; 5000 then Enter gave 240.

## D23 (r4) Invalid values in Styles get words (F48)
Was: an invalid font name had no mark, and with it (or an empty social link) Save styles dimmed
while the footer said "Saving changes every email". Now: the font field is `aria-invalid` with
the schema's "Use letters, digits and spaces" under it, and the footer names the first problem
("Fix the headings font above to save."). Not changed: an invalid hex is the shared `HexRow`'s
(red border, put back on close), the same as Pages' Styles.
Revisit if: `HexRow` gains a message in Pages.

## D24 (r4) Escape in a phone sheet shuts one layer (F49)
Was: the sheet's capture-phase Escape closed the sheet first and stopped the event, so an open
dropdown floated over the canvas. Now: an Escape from inside a listbox, menu, dialog or popper
is left to that layer. Shared editor: Pages' phone sheets too.
Evidence: at 375, Escape 1 shut the Backup font list with focus back on its trigger; Escape 2
shut the sheet.

## D25 (r4) A long value in a style row can't hide its label (F51)
Was: the value was `shrink-0`, so "Instrument Sans Condensed SemiBold" left "Headings" 11px.
Now: the value is at most half the row and cuts off (`min-w-0 max-w-1/2 truncate`). Shared with
Pages' Styles, whose values (hex, sizes, short names) fit well inside half.
Evidence: "Headings" whole at 84px beside a 110px cut-off value.

## D26 (r4) The size check waits for the canvas's tree (F55)
Was: the first render sent `{}` and got 400 "The design has no root." on every open.
Now: enabled only once the tree has `ROOT`. Evidence: one preview request on load, a 200.

## D27 (r4) One divider after the email's views (F57)
Was: the view toggles ended in their own divider and the shared toolbar added one.
Now: the email's is gone.

## D28 (r4) Yours to call: the canvas toolbar on a phone (F56)
At 375 the toolbar holds 427px in 359 (Pages: 394), so Layer actions and Style sit past the edge.
A fix means choosing which controls a phone drops (the email's four views, zoom), or a scroll
cue for the shared floating toolbar in both editors. A static fade like the list's tab strip
would also fade the last button when scrolled to the end and clip the toolbar's shadow.
Revisit if: the owner picks the controls a phone keeps.

## D29 (r5) Closing History or a phone sheet hands the focus back; a sheet takes it on opening (F50)
Was: History opened from state with no trigger, so closing it left the focus on the page; a
phone sheet left it on the page both ways, since its opener goes inert behind it.
Now: the History button is the dialog's trigger. A sheet focuses its current tab, else its first
button (never a text field, which would raise a phone's keyboard), and on closing gives the
focus back to what opened it, unless something else already has it. Shared editor: Pages'
sheets too.
Evidence: Escape from History left the focus on History. At 375, Insert's sheet focused its
Insert tab and Style's its first button, in the email editor and the page editor, and Escape
returned the focus to Insert or Style.

## D30 (r5) Folds last the visit, and a search's headings are only headings (F52)
Was: folds lived in the page's state, so Back opened them all while the old scroll came back
onto other rows; while searching, each heading was a tab stop announced "expanded" that did
nothing.
Now: the folded set is kept in memory for the visit, not stored. While searching (or in a view)
a heading is a plain row, or in the grid a plain heading, with its chevron's space kept. The
grid's `GridSection` takes `onToggle` as optional; Pages always passes one.
Evidence: Account emails folded, a row opened from Campaigns, Back: still folded, and that row
at 465px before and after. With `?q=e`, five headings, none focusable or "expanded".

## D31 (r5) Back to emails returns to the list as it was left (F53)
Was: Back went to plain `/admin/email`, dropping the list's search, view and layout.
Now: the list keeps its last address for the visit, and an account email's Back (and its
not-found link) returns to it. Campaigns' and Templates' Backs already went to their views.
Evidence: from `?q=reset&layout=grid`, open Reset password, Back: `?q=reset&layout=grid`.

## D32 (r6) The top bar's subject and preview text fill their rows (F8, reopened)
Was: each input kept the base control's 30px height, border and padding inside a 24px row, so
the two overlapped by 4px and a focused subject's box was cut off at the window's top.
Now: the input is the row (`h-full border-0 p-0 rounded-none`); the row's own fill shows hover
and focus. Evidence: both inputs 24px tall at the top of their 24px rows (y 0 and 26).

## D33 (r6) "In use" sits in the shared value column (F58)
Was: `grid-cols-[auto_1fr]` and right-aligned, so "The original" started 50px left of From's.
Now: the default row; the Draft badge wraps under it when the words are long.
Evidence: In use and From both start at x879 (1024 wide).

## D34 (r6) The Styles intro is Pages' size (F59)
Was: 12px at 1.6 in `pt-3 pb-1`. Now: 11px snug in `pt-1 pb-3`, as Pages' Styles intro.
Declined: the email editor's other panel help keeps `leading-[1.6]`. It is one value across the
email editor, forms, comments and design tools, so changing it is a system change, not this
scope's. Revisit if: the admin's panel help is set to one leading everywhere.

## D35 (r6) Social links and Shape read as Pages' labels and stacked rows (F60, F61)
Was: Social links was a section-weight heading; Shape's control sat in a second value column.
Now: Social links is an `h4` in the label style; Shape stacks its label over the full-width
control (`grid gap-1.5 py-1.25 pl-2.5`, as Pages' JSON and image fields do).
Evidence: Shape's label and control both start at x20 with the other labels.

## D36 (r6) Each row's ⋯ shows at rest (F62)
Was: hidden until hover or focus on a pointer screen: a blank 40px column with a rule, the only
such menu in the admin. Now: always shown, as Pages' rows, the grid and a phone show it.

## D37 (r6) The sending notice sits 16px from the table as from the toolbar (F64)
Was: 16px above, 8px below, so it read as part of the table. Now: `pb-2` in rows (the grid has
its own top space). Evidence: 16px above and 16px below at 1024.

## D38 (r6) The top bar's icon order stays (F63)
Declined: Preview comes from the shared top bar and History and Share from the email's own
actions slot; share-148b is adding a Share button to that slot now, and the brief says not to
restyle around it beyond spacing. Revisit if: share-148b lands and the order still differs from
Pages'.

## D39 (r7) Enter on a layer selects it, as a click does (F65)
Was: the editor's Enter shortcut ("select child") ran first and stopped the row's own click, so
a keyboard user couldn't select a layer they'd moved to. Now: on a row that isn't selected,
Enter is left to the row. Shared editor: Pages' Layers gain the same. Evidence: headless walk,
Enter on the third layer selects it.

## D40 (r7) Open Styles hands the focus to the Styles tab (F66)
Was: beside the canvas the button goes as Styles opens and the focus fell to the page. Now: when
the focus is lost it moves to the Styles tab (a phone's sheet takes it itself).

## D41 (r7) A sheet with no tab focuses Done, and Done is opaque (F67, F84)
Was (D29): a sheet took the focus onto its tab or its first button; with a block selected the
first button is Delete, so Enter, Enter deleted the block. Done was a small translucent chip.
Now: its tab, else Done; Done is the default size on the panel fill. Evidence: at 375 the Style
sheet opens with Done focused; Done is 30px on white.

## D42 (r7) Styles and the logo picker keep the focus in place (F68, F72, F73)
Was: Save, Discard and Remove link took away the control with the focus; Escape from the logo
picker left it on the page; Add a link scrolled in under the footer. Now: Save and Discard move
it to the footer's line ("Following your site's styles."), Remove to the next link (else Add a
link), Add to the new link's network, Escape back to Choose a logo; what takes the focus clears
the footer by 128px (it is 116px at its tallest). The picker change is in the shared
MediaPicker: wherever it opens from state, the focus goes back to where it was.

## D43 (r7) Enter and Escape in the subject keep the focus there (F74)
Was: both blurred to the page, where Backspace deletes the selected block. Now: the keys stay
in the field; Tab or a click leaves it.

## D44 (r7) Back to emails lands on the email just left (F75)
Was: the focus started on the page. Now: on its row (or card in the grid), without scrolling.
Evidence: headless walk, Enter on Reset password, Back: the row has the focus.

## D45 (r7) Declined: Hide and Lock stops, dead stops, the phone row inset, the render crop
F71 and F76 belong to the shared editor and every page, not this scope; F82: on a phone the
rows line up with the chevron, the heading's words start after it, as Pages' do; F83: the crop
is Pages' grid's and its renders'. Revisit if: Pages' editor takes the keyboard pass.

## D46 (r7) Discard is an icon at every width, and the subject gives up 10px (F77)
Was: "Discard changes" in words (136px) squeezed the saved state to one letter at 1024–1440,
and even as an icon the end column was 2–5px short. Now: an icon with its name and a tooltip,
and the subject block is `100vw−730px` (`−920px` at xl), 10px narrower. Evidence: with a draft,
"Saved" is whole (45px) at 1024, 1280 and 1440.

## D47 (r8) A field's focus is the product's token: yours to call (F69)
The list search and every other field show focus as `--fr-input-border-active`, a 7% border
(#00000012, #ffffff12 dark), and drop the outline; the caret is the rest. Pages' search is the
same field. Raising it changes every input in the product, which is a call on the look, not
polish inside this scope. Revisit if: the owner wants a visible field focus; then it's one
token in `packages/ui/src/tokens.css`.

## D48 (r8) A focused row has the system's ring, inside it (F70)
Was: `ClickableRow` showed focus as a 1.15:1 tint only. Now: the tint plus the 2px `--fr-tint`
outline at −2px, as a grid card's inset ring. Shared: every admin list with clickable rows
(Users, Forms, Newsletter checked) gains it. Evidence: computed `rgb(0,153,255) solid` on each.

## D49 (r8) The grid card's ⋯ chip and a long line's ellipsis (F78, F86)
Was: the chip's radius was `--fr-radius-control`, a token that doesn't exist (0), on `bg-card/90`
(3% white in dark: see-through over the render); an email's "goes to" line ended in the
detail's monospace ellipsis. Now: `rounded-(--fr-radius)` (8px, the button's own) on
`bg-panel`; the line truncates in its own sans face. GridCard is Pages' too. The r8 diff's
"cut off" 2 → 4 at 1440 is these two lines, cut before too: the measurement now sees them
because the span with the words truncates; the list shows them whole.

## D50 (r8) The current tab's count steps up a fill (F79)
Was: the count's `bg-muted` on the current tab's `bg-muted`, so it vanished. Now: `bg-button`
on the current tab only (#f3f3f3 → 5% black over it; #1f1f1f → 6% white).

## D51 (r8) Address stacks like Shape; the subject labels sit on their values' baseline (F80, F81)
Was: Address's label centred on a two-line field; Subject and Preview text sat 2.5px above
their values. Now: Address is label over field at x20 (`grid gap-1.5 py-1.25 pl-2.5`); the top
bar's rows align `items-baseline`. The r8 diff's extra "spacing a hair" at 375 is the 5px
count (20, unchanged since r6) now a third of the 6px count (58 → 60 with Address's gap).

## D52 (r8) Save styles stays small (F85)
Declined: Pages' Styles tab saves with "Publish styles", also `size="sm"`. Same size as the bar.
