---
title: Overlays
summary: Build modals, drawers and banners in the page editor, open them from any button or by themselves after a delay, scrolling or a visitor heading to leave, and collect signups with a form inside.
section: Your site
updated: 2026-11-30
---

An overlay sits over your pages: a **modal** in the middle of the screen, a **drawer** that slides in from a side or the bottom, or a **banner** along the top or bottom. You build it in the page editor like any page, from text, images, buttons and forms, and it opens when a visitor clicks a button or by itself when the moment is right.

## Make one

Go to **Admin → Overlays** and choose **New overlay**. Pick a starter:

- **Newsletter signup**: a modal with a heading, a line of text and a signup form, shown as visitors head to leave, once a week at most. It uses one of your forms, or makes a new newsletter form for you.
- **Promotion**: a banner with a line and a button, shown after 3 seconds, once a visit.
- **Blank**: a modal with a heading, a line and two buttons to make your own, opened by a link.

Name it, choose Modal, Drawer or Banner, and select **Create overlay**. The editor opens with the canvas at the overlay's size, so what you see is what visitors get. Select the overlay itself (click an empty spot or the top of Layers) to see its settings on the right.

## Open it from a button

Every overlay has a link like `#overlay-newsletter-signup`, shown at the top of the editor and in its settings, with a button to copy it.

To open it from a button or any linked layer, select the layer, set **Link to** to **Open an overlay** and pick the overlay. It works on any page, in the header and in the footer. Inside an overlay, choose **Close the overlay** to make a button that closes it, like "No thanks".

## Make it open by itself

Under **Shows itself** in the overlay's settings, turn on any of:

- **Heading to leave**: when the pointer heads for the browser's tabs or address bar. This only happens on computers, so add a delay or scrolling for phones and tablets.
- **After a delay**: after a number of seconds on the page (1 to 600).
- **After scrolling**: once the visitor is a percentage of the way down the page.

**Only in countries** limits these to visitors in the countries you pick. With no other trigger on, it shows as the page opens for visitors there. When a visitor's country isn't known, it doesn't show.

Under **On pages**, choose **All** or **Chosen** pages and folders (a folder covers every page in it), and add any to leave out under **Except**. These pages only decide where it shows by itself; a button always opens it.

If your cookie banner is asking a visitor, an overlay waits until they've answered, so the two never stack.

## How often

**How often** sets how often it shows by itself to the same visitor: **Every time**, **Once per visit**, **Once every few days** (you choose the days) or **Once ever**. Someone who sends its form isn't asked again.

This is counted in each visitor's own browser, without cookies, and nothing is sent anywhere. It only stops the overlay repeating itself, so it doesn't need cookie consent. Visitors who clear their browser's data, or use another browser, count as new.

## Closing

Choose how visitors close it: the **Close button**, the **Escape key** and **Click outside** (not for banners). Everyone has to be able to close it, so keep the close button, or for a modal or drawer turn on both Escape (for keyboards) and Click outside (for mice and touch). A banner keeps its close button.

## Forms in overlays

Put a Form block in an overlay (the Newsletter signup starter has one) and every answer sent from it is marked with the overlay. You'll see it in the form's inbox, in the answer's details, in the CSV export, and in Slack, email and webhook notifications.

Under **Its form**, choose what happens once it's sent: show the thank-you, or **Close**, which shows the thank-you for a moment and then closes the overlay.

## Preview and publish

**Preview on page** opens the overlay over a page of your site as visitors will see it, from the draft, for you only. A form in a preview doesn't send anything.

Publish the overlay to put it live. Unpublishing takes it off every page; the buttons that link to it stay, so change them too. If one of its chosen pages has been renamed or deleted, publishing tells you which, so you can remove it first.

## For every visitor

- Modals and drawers hold the page still behind them, keep the keyboard inside until they close, close with Escape when you allow it, and put the visitor back on the button that opened them.
- Banners leave the page scrolling and usable, and one that opens by itself doesn't take the keyboard away from what the visitor was doing.
- Visitors who've asked their device for less motion see overlays appear without sliding or scaling.
- Overlays aren't part of your page's HTML, so search engines see the page as you published it, and pages without overlays load nothing extra.

## Measure and test

Your analytics count each time an overlay shows (and what opened it), closes (and how) and gets acted on (its form sent or a link in it followed). In an A/B test, choose **Saw an overlay** or **Acted on an overlay** as the goal and pick the overlay. To test two versions of an overlay, put a split test inside it; to test whether it helps at all, test the section with the button that opens it.

## Good to know

- One overlay shows at a time. A link in an overlay that opens another replaces it.
- A link from another page, like `/pricing#overlay-newsletter`, opens the overlay when that page has it: it shows itself there or links to it.
- Overlays aren't translated yet: visitors on a translated page see the overlay as you wrote it.
- A page shows up to 10 overlays.
