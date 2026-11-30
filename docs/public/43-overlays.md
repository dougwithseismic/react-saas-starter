---
title: Overlays
summary: Design modals, slide-ins, banners, full-screen takeovers and corner cards right over your pages, open them from any button or by themselves, and collect sign-ups with a form inside.
section: Your site
updated: 2026-11-30
---

An overlay sits over your pages: a **modal** in the middle of the screen, a **slide-in** from a side or the bottom, a **banner** along the top or bottom, a **full screen** takeover, or a small **corner** card that leaves the page usable. You design it in the page editor, over a real page of your site, from text, images, buttons and forms. It opens when a visitor clicks a button, or by itself when the moment is right.

::video{demo="overlays" title="Overlays"}

## Start from the gallery

Go to **Admin → Overlays** and choose **New overlay**. The gallery shows every starting point in your site's own styles, over a sketch of a page. Filter by what it's **For** (growing your list, announcing something, converting, asking a question, or starting blank) and how it **Shows as**. The filters stay in the address, so a view can be bookmarked or shared. Point at a card, or tab to it, to see it arrive.

Choose **Use this** and the overlay is made and opens in the editor, named after its starter. Starters that collect something (a sign-up, a download, a demo request, a rating) also make a draft form named after the overlay. Nothing is live until you publish.

## Design it over your page

The editor shows the overlay over a page of your site, dimmed by its backdrop, at its own place and width, as visitors will see it. The page behind is there to look at: nothing in it can be selected.

- **Behind it**, in the toolbar at the bottom, picks the page: the first page the overlay shows on, or your home page. Choose **Plain canvas** to see the overlay alone.
- **Play** runs its entrance again.
- Switch to tablet or phone to see it at that size, including what it becomes on phones.

Select **Frame** at the top of Layers, or the overlay's edge, to design the box itself:

- **Style** sets its fill and text colour, corners, border, shadow and padding, and how tall it can get. Taller content scrolls inside it.
- **Overlay** holds its settings, in five parts: **Design**, **Opens when**, **Who sees it**, **How often** and **After sending**. Each part says what it's set to while folded.

Under **Design**, choose the kind, where it sits, its width and what it becomes **On phones** (the same, a bottom sheet, the whole screen, or nothing). Then its **Backdrop** (colour, opacity and blur), its **Entrance** (slide, fade, scale, pop or none, how long it takes and how it eases) and how it closes. Every change saves as you go and can be undone.

## Forms in overlays

Select a Form block in the overlay to set up its form there:

- **Form** lists your forms to search, each with whether it's live and how many questions it asks.
- **New form** makes a draft form named after the overlay, with an email field, and chooses it.
- **Edit fields** opens the form's canvas over the editor, as on its **Build** tab: add, change and reorder questions and the blocks between them, with its own undo. Changes save as you go. Choose **Done** and the overlay shows them; if something couldn't save, it says so and asks before closing without it.
- **On the canvas** switches what the overlay shows: the form, or its **Thank you**, **Error** or **Closed** screen, so you can check each one in place. This changes only your view: visitors start on the form.

Every answer sent from an overlay is marked with it, in the form's inbox, the answer's details, the CSV export, and Slack, email and webhook notifications. Under **After sending**, choose what happens next: the thank-you inside, the thank-you and then close after a few seconds, or go to a page.

## Open it from a button

Every overlay has a link like `#overlay-newsletter-signup`, shown at the top of the editor, with a button to copy it.

To open it from a button or any linked layer, select the layer, set **Link to** to **Open an overlay** and pick the overlay. It works on any page, in the header and in the footer. Inside an overlay, choose **Close the overlay** to make a button that closes it, like "No thanks".

## Make it open by itself

Under **Opens when**, turn on any of:

- **Heading to leave**: when the pointer heads for the browser's tabs or address bar. This only happens on computers, so add a delay or scrolling for phones and tablets.
- **After a delay**: after a number of seconds on the page (1 to 600).
- **After scrolling**: once the visitor is a percentage of the way down the page.

Under **Who sees it**, choose **Show on** all pages or **Chosen** pages and folders (a folder covers every page in it), and add any to leave out under **Except**. These decide only where it opens by itself: a button always opens it. **Only in countries** limits it to visitors in the countries you pick; with nothing on under Opens when, it opens as the page loads for visitors there. When a visitor's country isn't known, it doesn't open.

If your cookie banner is asking a visitor, an overlay waits until they've answered, so the two never stack.

## How often

Under **How often**, choose how often it opens by itself for the same visitor: **Every time**, **Once per visit**, **Once every few days** (you choose the days) or **Once ever**. Someone who sends its form isn't asked again.

This is counted in each visitor's own browser, without cookies, and nothing is sent anywhere. It only stops the overlay repeating itself, so it doesn't need cookie consent. Visitors who clear their browser's data, or use another browser, count as new.

## Closing

Under **Design**, choose how visitors close it: the **Close button** (an icon, or an icon and "Close", inside the box or just outside it), the **Escape key** and **Click outside** (for modals and slide-ins). Everyone has to be able to close it, so keep the close button, or for a modal or slide-in turn on both Escape (for keyboards) and Click outside (for mice and touch). Banners, corners and full screen keep their close button.

## Preview and publish

**Preview on page** opens the draft over a page of your site, for you only, with a bar to open it each way visitors would: as they head to leave, after the wait, at the scroll point, or from its link. A form in a preview doesn't send anything.

**Publish** checks the overlay first, and tells you when:

- nothing can open it yet: it has nothing under Opens when and no published page links to it;
- a page or folder it's chosen for has gone;
- a banner takes up more than a third of a phone's screen (checked at a phone's size, whatever the editor shows);
- its form is a draft, closed or deleted.

**Fix** takes you to the setting to change. A draft form can publish with the overlay: leave **Publish the form too** ticked and choose **Publish both**, and the two go live together, or neither does. These are warnings, so you can publish anyway. Pages with a Form block get the same check for a draft or deleted form. **Schedule** runs the checks too; a scheduled publish can't ask, so it won't go ahead while a form on it is a draft, and the checks offer to publish the form now. Unpublishing takes the overlay off every page; buttons that link to it stay, so change them too.

## For every visitor

- Modals, slide-ins and full screen hold the page still behind them, keep the keyboard inside until they close, close with Escape when you allow it, and put the visitor back where they were.
- Banners and corners leave the page scrolling and usable, and one that opens by itself doesn't take the keyboard away from what the visitor was doing.
- Visitors who've asked their device for less motion see overlays appear without moving.
- Overlays aren't part of your page's HTML, so search engines see the page as you published it, and pages without overlays load nothing extra. The one exception is a top banner that **Makes room**: a hidden copy keeps its room from the first paint, so the page never jumps, and it opens with the page. Visitors it won't show to (they've seen it, or sent its form) get no room.

## Measure and test

Your analytics count each time an overlay shows (and what opened it), closes (and how) and gets acted on (its form sent or a link in it followed). In an A/B test, choose **Saw an overlay** or **Acted on an overlay** as the goal and pick the overlay. To test two versions of an overlay, put a split test inside it; to test whether it helps at all, test the section with the button that opens it.

## Good to know

- One overlay shows at a time. A link in an overlay that opens another replaces it.
- A link from another page, like `/pricing#overlay-newsletter`, opens the overlay when that page has it: it opens itself there or links to it.
- Overlays aren't translated yet: visitors on a translated page see the overlay as you wrote it.
- A page shows up to 10 overlays.
