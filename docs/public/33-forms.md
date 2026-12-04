---
title: Forms
summary: Build forms with steps and show/hide rules in Admin, drop them on any page, and work every answer in an inbox with the page, campaign and first visit it came from.
section: Your site
covers-features: forms
covers-screens: /admin/forms, /admin/forms/new, /admin/forms/$formId
covers-settings: form
covers-api: Forms, Forms admin
covers-env: TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY
sources: apps/server/src/modules/forms/**, packages/contracts/src/form*.ts, apps/web/src/features/forms/**
---

Admin → Forms builds the forms your site needs: contact, lead capture, demo requests, job applications, feedback, RSVPs. Forms can have several steps and rules that show or hide questions. You don't need a form tool, and answers stay in your own database.

::video{demo="forms" title="Forms"}

## Build a form

1. Go to Admin → Forms and choose **New form**. Pick a template (Contact, Lead capture, Demo request, Newsletter, Email only, Job application, Feedback with NPS, Event RSVP) or start blank.
2. The **Build** tab shows the form as visitors will see it. Click any question to edit it on the right. Add questions from the palette; each new one goes in after the one you selected.
3. Split long forms into **steps**. Visitors get a progress bar or numbered steps, and can go back without losing their answers.
4. Add **rules** to show a question or a whole step only when an earlier answer matches. For example, show "Company size" only when "I'm buying for" is "A team". A hidden question is never required, and anything sent for it is dropped.
5. Choose **Publish**. Edits save as you go, but visitors only see them when you publish again, so you can work on a live form safely.

On the forms list, tick several forms to close, reopen, duplicate or delete them at once. Each form's menu also has **Rename**.

Question types: short and long text, email, phone, number, web address, dropdown, single and multiple choice, a consent checkbox, date, rating (good for NPS), file upload, and hidden fields filled from a link (`?plan=pro`) or a fixed value. Headings and paragraphs break a form up.

- A **rating** can show as **Numbers** (0 to 10 for NPS, or 1 to 5), **Stars**, **Faces** (1 to 5) or **Thumbs** (up or down), with words under each end like "Not likely" and "Very likely". Every style works with the keyboard and a screen reader, and is easy to tap on a phone.
- **Single** and **multiple choice** can end with **Other, with a box**. Picking it shows a short box to say what, and the answer reads "Other: what they typed" in the inbox, the CSV and notifications.

## Take files

Add a **File upload** question for CVs, briefs, receipts or screenshots. In its settings, choose what it takes (images, PDFs, Office documents), the largest file (up to 25 MB, 10 MB by default) and how many files (up to 10). Visitors see those limits under the question.

- Files upload as soon as they're picked or dropped, with a progress bar, so sending the form is instant. The send button waits for any upload still going.
- The wrong type or a file that's too big is refused straight away, with what the question takes. The server checks the file itself too: a file renamed to look like a PDF is refused, and so are Office files with macros.
- Files are private. They open from the inbox for admins only (viewers see the names), and the CSV links to them. Webhooks get a link that works for 7 days.
- Deleting an answer or a form deletes its files. Files that were uploaded but never sent are deleted after a day.

## Design what visitors see after

A form has three screens besides its questions. **Thank you** shows after someone sends it, **Error** shows if sending fails, and **Closed** shows when you close the form or it has had its most answers for the day.

1. In the **Build** tab, pick **Thank you**, **Error** or **Closed** in the switcher above the form.
2. The screen opens in the page editor. Double-click to change the words in place (Enter finishes a heading, Shift+Enter starts a new line), add images, buttons, columns, video and the other blocks **Insert** offers for a form's column, and style them for desktop, tablet and phone like a page. Colours show by name, like **Form text** and **Form accent**, with a swatch.
3. A button or link can act on the form: set **Link to** to **Act on the form**. On **Error** choose **Try again** (sends the same answers again, once) or **Back to the answers**; on **Thank you**, **Send another** (starts over).
4. Choose **Publish**. Screens go live with the form, like its questions. If a change couldn't be saved, Publish waits until you fix or undo it, so it never publishes an older version.

To see the screens as a visitor would, choose **Try it** on the **Form** screen, then **Sends**, **Send fails** or **Closed** above the form, at desktop or phone width. Nothing is sent.

Every form starts with plain screens in its own words, so existing forms look as they did until you change them. **Reset to default** puts a screen back. When sending fails, visitors' answers are kept, so Try again or Back to your answers never loses what they typed, and an answer sent twice that way is only filed once. With Turnstile on, Try again runs a fresh check on the Error screen first.

## Put it on a page

In the page editor, open **Insert** and add a **Form** block, then choose your form in its settings. Pick a card or plain layout and a light or dark tone to suit the section. The form is in the page's HTML, so it loads instantly and search engines see it.

## What happens when someone sends it

- The server checks every answer against the published form. Visitors see the same messages under each question before they send.
- They see your Thank you screen, or go to a page you choose, like `/thanks` (Settings → After sending). Under **By their answer** you can send them to the page that fits what they chose instead: "If What are you building? is A shop, go to /features/store". The first that matches wins.
- The answer lands in the form's **Submissions** inbox with the page they were on, the referring site, the campaign tags and ad click ids, the page they first landed on, the tests they were in, their device and country, and their account if they were signed in.

**Spam protection is always on.** A field only bots can see, a check that the form wasn't sent faster than a person could, and a daily cap per form. Add Cloudflare Turnstile keys (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`) on the server for an invisible human check as well. Suspect answers are kept under **Spam**, never deleted, so you can restore a real one.

## Make it a quiz

Settings → **Quiz** turns a form into a quiz. Set the right answers and an explanation for each choice, short text or number question, then a pass mark and how many tries people get (leave it blank for any number).

- A quiz is taken signed in, so tries count per person. The right answers stay on the server until a try is marked.
- Every question with a right answer counts. One that a rule hid counts as wrong, so steering the rules can't raise a score. A form in quiz mode with no right answers set is an ordinary form.
- People see their mark in place of the Thank you screen, with **Retake** while they have tries left. The right answers show once they've passed or used every try.
- Tries skip the speed check and the daily cap, but stay limited per person, so a whole class can take a quiz at once. A try that's refused (no tries left, too many in a row, the quiz not open yet) shows why above the button, keeps the answers and never shows Thank you.
- A quiz that completes a course lesson only opens to people that lesson is open to. Admins can always open it. Tries count per form, so a quiz used in two courses shares one count.

## Send answers on

The form's **Connect** tab emails each answer to the team, posts it to Slack, replies to the sender, adds people who ticked your consent box to the newsletter, or sends it to Zapier, Make, Google Sheets, HubSpot or your own server with a signed webhook. See [Connect forms](/docs/connect-forms).

## Work the inbox

The Submissions tab lists answers newest first. New ones are bold.

- Filter by Inbox, Starred, New, Archived or Spam, choose a date range, and search across the answers.
- Open one to see every answer, where they came from, and where it was sent (with a retry for anything that failed). It's marked read when you open it.
- Select several to mark them read, star, archive, file as spam or delete.
- Choose **Add** to file a lead from a call or an email yourself, and **Edit answers** on an open one to fix a typo or fill in what you learned later. Every question is there and none is required, but what you type must be valid (a real email, a number in range). Answers you add say who added them and aren't counted in Results.
- Use the keyboard: `j` and `k` to move, `s` to star, `e` to archive and move on, `u` for unread, `/` to search.
- **Export CSV** downloads the rows you're looking at, with a column per question and the source columns.

## See how it converts

The **Results** tab shows how many visitors saw the form, started it and sent it, for the last 7, 30 or 90 days. Visitors who found it closed count too, and **Saw it** says how many. It shows conversion from seeing it and finishing once started, answers each day, and the sources the answers came from. Multi-step forms show where people stop between steps.

Admins aren't counted, so test it signed out. To test a change against the form, choose **Submitted a form** as an A/B test's goal and pick the form. See [A/B and bandit tests](/docs/ab-and-bandit-tests).

### Scores

Questions with a score show it on the **Results** tab too:

- a 0 to 10 rating shows its **NPS** (the share of promoters, 9 or 10, minus the share of detractors, 0 to 6), the three groups and the score week by week;
- faces or a 1 to 5 rating show **CSAT**, the share who gave 4 or 5, and the average;
- "How would you feel if you could no longer use us?" shows the **product–market fit** score, the share who'd be very disappointed, against the 40% line;
- thumbs show the share of thumbs up, by page;
- other choices show each option's share, with what people wrote under Other.

Follow-up questions shown because of the score, like "What would make it a 10?", are listed under it, grouped by answer. The score is worked out from each question's settings; to change it or turn it off, choose the question on the **Build** tab and set its **Score**. Spam and answers you added yourself aren't counted.
