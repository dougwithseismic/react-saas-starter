---
title: The newsletter
summary: Write posts in Admin → Newsletter, publish them to /newsletter on your site and email them to your confirmed subscribers from your own domain, with paid posts behind a paywall break, polls readers answer with one click, one-click unsubscribe and results you can trust. Add audio to a post and it's a podcast episode, with a public feed for Apple Podcasts and Spotify and a private feed for each paying member.
section: Growth
covers-features: newsletter
covers-screens: /admin/newsletter, /admin/newsletter/sending, /admin/newsletter/import, /admin/newsletter/podcast, /admin/newsletter/$postId, /admin/newsletter/grow
covers-settings: newsletter, referral
covers-tools: draft_post, update_post, schedule_post, post_results, newsletter_health, get_post_text, save_post_translation
covers-api: Newsletter
sources: apps/server/src/modules/newsletter/**, apps/server/src/modules/polls/**, packages/contracts/src/newsletter*.ts, packages/contracts/src/podcast.ts, packages/contracts/src/polls.ts, apps/web/src/features/newsletter/**, apps/web/src/features/polls/**, apps/server/src/modules/agent-tools/post-translation-tools.ts
---

The newsletter puts your posts on your own site and in your subscribers' inboxes, from your own domain, with your own Stripe plans deciding who reads the paid ones. You write a post once. Publishing puts it in your archive at `/newsletter` and sends it to everyone who confirmed their email.

::video{demo="newsletter" title="Newsletter"}

## What visitors see

`/newsletter` lists your published posts, newest first, with topic filters, a search and the signup form. **Load more** brings the next twelve. Each post has its own page at `/newsletter/<post>`, with its cover, authors and topics, its own title and description for search results and a share card.

A post with a paywall break shows everyone the part above the break. Readers whose plan passes the post's lock read the rest; everyone else sees a button to subscribe or upgrade where the paid part would be. The paid part never reaches a visitor's browser, the RSS feed, your sitemap, your `llms.txt` files or your site search.

Your posts are in the RSS feed at `/newsletter/rss.xml`.

### Comments

A post on the web has a **Comments** section under it. Anyone signed in can comment, or only members on a paid plan if you choose so in **Admin → Comments → Settings**. Your authors' comments are marked **Author**. A post's comments come with its page, so readers and search engines see them with commenters' display names only. Moderate them in **Admin → Comments**, and turn them off for one post with its **Comments** switch in the editor.

## Set up sending

Sending stays off until your domain is ready, and Admin → Newsletter says why at the top.

1. Go to **Admin → Newsletter → Sending**.
2. Fill in the from name and address, a reply-to address if you want replies somewhere else, and your **postal address**. The law in most countries asks for it, and every email carries it in the footer.
3. Set the **sending domain**. Use a subdomain such as `news.yourdomain.com`, so the newsletter's reputation stays apart from your sign-in and receipt emails.
4. Add the records the page lists to your domain's DNS: SPF, DKIM and DMARC, each with the exact name and value to paste.
5. Choose **Check again** beside the records. Each shows pass or fail, and a failing one says what to add. Sending opens once all three pass.

Whoever runs your server also connects the email provider: Resend by default, or Amazon SES. The newsletter section of the handbook lists the settings.

A new domain starts with a **warm-up**: a daily cap that starts at 50 emails and rises over the first two weeks, so inbox providers learn to trust it. A larger list goes out over several days while it lasts. You can turn the warm-up off once your domain has a sending history.

## Write and send a post

1. Go to **Admin → Newsletter** and choose **New post**. Give it a title, and start blank or from a [template](/docs/email#templates-buttons-and-cards).
2. Write an optional subtitle and the post itself. Type `/` for a button, a card for one of your posts or products, or two columns. Add a cover, authors and topics if you like.
3. To make part of the post paid, insert the **paywall break** where the free part should end, and choose who reads past it: anyone signed in, any paid plan, some plans, or a feature.
4. Choose where it goes (web and email, web only or email only) and who it's emailed to: everyone, free subscribers, paid subscribers, and the topics they chose. **Only people in a segment** narrows it further to a [segment](/docs/automations#segments) of people by plan, tags or purchases, read when the post sends. The exact number of recipients shows before you send.
5. Set the email's subject and preview line.
6. Choose **Publish and send**. The dialog shows exactly who gets it and runs the **pre-send check**: an empty post, images without alt text, an email too long for Gmail to show in full, a subject inboxes will cut, phrasing spam filters dislike, links that look broken, and cards whose post or product is gone.
7. Choose **Send a test** to get both copies yourself: the whole post, and the free copy that stops at the break.
8. Publish now, or choose **Schedule** to pick a time. While it sends, the post's **Results** tab shows how far it's got, with **Cancel** and, for a paused send, **Resume send**.

### Design a post on the canvas

Under the post's words, **Design it on the canvas** opens it in the email editor, the same canvas as campaigns and your pages, starting from blocks made from what you wrote. Lay it out with sections, columns, images, buttons and cards for your posts and products. Subscribers get the design, and the post's page on your site draws the same design in your site's styles, with its title, cover, episode and poll around it. Changes save as you go, and the post has its [history, comments and share links](/docs/email#history-comments-and-sharing) there. Publishing and sending stay in the post editor. Once a post is published on the web, each change shows on its page as it saves.

Back in the post editor, a designed post shows **Open the canvas** and **Write it in Markdown again**, which asks first and drops the design when you save. A post with a paywall break stays in Markdown for now. Posts you write in Markdown are unchanged.

## Podcasts

A post with audio is a podcast episode. It gets everything a post has (its page, the archive, the paywall, the email) and a player, and it goes into your podcast's feed for Apple Podcasts, Spotify and every other podcast app.

### Publish an episode

1. Upload the episode to **Admin → Media** as an MP3 or M4A file, up to 100 MB.
2. In a post, choose **Choose audio** beside **Podcast episode** and pick the file. Its length is read from the file; if it can't be, type the minutes.
3. Add its episode and season numbers if you use them, and choose **Full episode**, **Trailer** or **Bonus**. Tick **Explicit** if it is.
4. Tick **Members only** to keep it for paying members. If the post has no paywall break, one is added, and its lock decides who hears the episode, as it decides who reads the paid part.
5. Write the show notes in the post, and publish. Choose **Web only** if you don't want to email it.

On the episode's page, visitors get a player with play, back 15 seconds, on 30 seconds and speed. In the archive, the episode shows its length instead of a reading time. The email can't play audio, so it has a **Listen to the episode** button to the post's page. A members' episode shows its player locked to anyone the lock keeps out, with the paywall below.

### Set up the show

In **Admin → Newsletter → Podcast**, describe the show: its name (your site's name if blank), description, host, artwork, Apple's category, language, whether it's explicit, and the owner's name and email. The artwork is a library image at least 1400 × 1400 pixels; it's sent as a square, cropped around its focal point.

The page lists what Apple and Spotify still need and says **Ready to submit** once your show has them, with at least one free episode published. Then submit the public feed's address it shows, once, at [Apple Podcasts Connect](https://podcastsconnect.apple.com) and [Spotify for Creators](https://creators.spotify.com). Spotify sends a code to the owner's email to prove the show is yours, and the email is in the feed, so use one you don't mind being public. New free episodes reach both apps on their own. Paste the show's Apple and Spotify pages back in, so episode pages link to them.

### Private feeds for paying members

The public feed, at `/newsletter/podcast.xml`, carries your free episodes. Members' episodes are never in it. Instead, each signed-in reader can choose **Listen in your podcast app** on an episode, then **Show my private feed**, to get their own feed address. It carries the free episodes and the members' episodes their plan opens, and they paste it into their podcast app.

- The feed is checked every time their app fetches it. If their plan ends, the members' episodes drop out of it and stop playing; if they subscribe again, the episodes come back.
- **Make a new address** replaces it if they've shared it. The old address stops working, along with every episode link in it.
- Private feeds ask podcast directories not to list them, and Admin only shows how many there are, never whose.
- The demo login doesn't get one.

## Ask a poll

Ask your readers a question in a post. In the editor, choose **Add a poll** at the end, write the question and two to ten answers, and choose whether readers can pick more than one, when voting closes (or leave it open), and whether results show after they vote or only to you.

The poll comes at the end of what each reader gets: after the free part for readers the paywall keeps out, after the paid part for those it lets in.

- **In the email**, each answer is a link. One click records that subscriber's vote, with no sign-in, and opens a page with the results, where they can change their answer until the poll closes. Each subscriber has one vote. Link scanners that open every link in an email don't vote, and links in a test send count nothing.
- **On the site**, signed-in members vote on the post's page. Someone who subscribed with the same address as their account (once it's verified) has one vote, whether they vote from the email or the page.

The post's **Results** tab shows how many people voted, on the site and from the email, and each answer's votes. Nobody, you included, sees who chose what in a newsletter poll. If you edit the poll after it goes out, taking an answer away deletes its votes, and the editor says so before you save.

On a new site, the newsletter's first issue ends with a poll, so you can see one working, with nobody's votes yet. It's only added to a first issue you haven't edited, once; change it or take it out in the editor like any poll.

## Bring your newsletter over

If you're leaving Substack, beehiiv, Ghost or Kit, bring your archive and your list with you in **Admin → Newsletter → Import**.

1. Choose where you're coming from, and whether you're bringing **Posts** or **Subscribers**.
2. Choose the export:
   - **Substack:** the zip from Settings → Exports. It holds your posts and your subscriber list.
   - **beehiiv:** the posts CSV and the subscribers CSV from Settings → Export data.
   - **Ghost:** the JSON export for posts, and the members CSV. Add your Ghost site's address so its images come over too.
   - **Kit:** your subscriber export, and your public posts' RSS feed saved as a file, because Kit's exports don't include posts.
3. For subscribers, tick the box to confirm they subscribed to your newsletter there.
4. Choose **Check**. You'll see what would come over, row by row, and anything that can't be imported, with the reason. Nothing is saved yet.
5. Choose **Import**.

Posts keep their dates, and paid posts keep their paywall break. They go on your site but aren't emailed again. Subscribers come over as they stood: anyone who unsubscribed stays unsubscribed, and bounced addresses and spam complaints go on the suppression list. Nobody you import gets an email until your next post. Importing the same export again only adds what's new.

People who pay you on the old platform keep paying through your Stripe account, untouched. For now they get the free posts here.

## Grow your list

**Admin → Newsletter → Grow** holds welcome emails, referrals and recommendations. It shows counts only, never a subscriber's address.

Until sending is set up, the page warns **Welcome emails aren't sending**, with **Open Sending**. Nobody is queued for a welcome email meanwhile, so turning one on sends nothing.

### Welcome emails

There are two series of up to three emails each: **New subscribers** get theirs once they confirm their address, and **Paid upgrades** when a member upgrades to a paid plan. For each email, choose **Write it** (or **Edit**):

1. Turn on **Send this email**.
2. Set **Days after**: 0 sends it straight away, and the most is 60.
3. Write the **Subject**, an optional **Preview line** and the email itself.
4. Choose **Save**, then **Send a test** to get the saved email yourself.

Each email's row shows how many it went to, how many are waiting for their day, and how many clicked, opened and unsubscribed. Welcome emails go out through the same sending as posts, so suppressions, the warm-up and unsubscribes apply, and they carry the same footer. [Automations](/docs/automations#automations-for-people)' emails use this sending too, but in a plainer frame: no headline or open tracking, a footer that says why the person is getting it, and an unsubscribe that stops only automation emails. Turning one off skips everyone still waiting for it. One that couldn't go within two days of its time, because sending was paused say, is skipped rather than sent late.

### Referrals

Switch on **Turn on referrals** and every email's footer gets **Refer a friend**. It opens the subscriber's own page, with no sign-in: their link to share (`/newsletter?friend=<code>`) with **Copy link**, how many friends subscribed through it, how many are waiting to confirm, and what they can unlock. Only they see it; nobody sees anyone else's count.

A friend who arrives through the link counts whichever way they sign up: the newsletter form, an overlay, a paywall's **Free with your email** box, or a free tool's "send me new tools" box. A referral counts once the friend confirms their address. Signing up again with your own address (a +tag or Gmail's dots included), or with a throwaway inbox, is refused. Referrals never earn affiliate commission. The card counts **Referrers** (with a confirmed referral), **Confirmed**, **Waiting**, **Refused** and **Rewards granted**. While referrals are off, links count nothing, and subscribers keep their count and what they unlocked.

**Milestones** are what a subscriber unlocks at a number of confirmed referrals, up to 10 of them. Choose **Add a milestone**, set **Referrals** (1 to 1,000) and pick the **Reward**:

- **A download**, one of yours in **Admin → Audience → Downloads**;
- **A course**: they claim it from their page once they have a verified account with the same address;
- **A Stripe coupon code**: make the coupon and its promotion code in Stripe, then enter the code. Everyone who unlocks it sees the same code, to enter at checkout;
- **A thank-you**, with nothing to hand over.

Give it a **Name** subscribers see and, if you like, a **Message** shown once it's unlocked. Each subscriber gets each reward once. Turning off **Can be unlocked** takes the milestone off subscribers' pages and stops anyone unlocking it, without deleting it.

### Recommendations

Vouch for up to 12 other newsletters with **Recommend a newsletter**: give its **Name**, its **Address** (its sign-up or home page, starting `https://`), **Why you recommend it** and a **Logo**. Readers see them in the **Newsletter recommendations** block, and the first three right after they subscribe. A reader's click goes through your site, which counts it (link scanners left out), and the arrows change the order.

## Unsubscribes, bounces and complaints

Every email has a one-click unsubscribe, both in the mail app's own button and in the footer, and a **Manage what you get** link that lets subscribers choose topics or leave, with no sign-in. An unsubscribe stops the next email, even one already on its way out.

When an address bounces for good, or someone marks your email as spam, it goes on the suppression list and gets nothing more. A temporary bounce, such as a full mailbox, is tried again a few hours later, up to three times. If spam complaints for a send reach 0.3%, sending pauses until you look and choose **Resume sending** under **Sending**. The suppression list is there too, where **Suppress** adds an address by hand.

## Results

Each post's **Results** tab shows how many it went to, delivered, bounced, complaints, unsubscribes, clicks per link and, for a post with a poll, its votes.

Opens are labelled "includes Apple Mail privacy opens", and opens that look automatic, such as Apple's privacy proxy or a company's link scanner, are counted apart. Clicks from scanners are left out. Judge a post by its clicks: opens are a rough guide at best.

Admin → Analytics → **Newsletter** shows what each post's readers went on to do: visits, sign-ups, first paid plans, orders and the money they paid, credited to the newsletter visit nearest before it within 30 days. Refunds and lost chargebacks are taken off, for plan invoices and store orders alike. Admin → Analytics → **Revenue** shows the newsletter's share of each month's takings; see [Analytics and the audience](/docs/analytics-and-the-audience#revenue).

## Sell a paid newsletter

A paid newsletter is a plan, like any other. Add a plan for it (a "Supporter" plan, say) in your billing settings, then set your paid posts' lock to that plan. Subscribers who buy it read paid posts on the site and get the whole post by email; everyone else gets the free copy with a button to upgrade.

## Agents

Your connected agent can draft posts and edit drafts (a poll included), read a post's results (its poll's too) and check sending health. It never sends: when it suggests a time, the post stays a draft until an admin confirms the schedule in the editor. Turn on `draft_post`, `update_post` and `schedule_post` in **Admin → Agents** first.

It can also translate a post into your site's other languages, for the web:

- it reads the post's words with `get_post_text`, field by field: the title, subtitle, body, the part below the paywall break, and the search title and description, each beside the translation so far, with the fields whose original changed since they were translated;
- it saves its translation with `save_post_translation`, into that language's draft. Every link, image and web address has to stay exactly as in the original, or the save is refused: only the words change.

Nothing is published. The draft waits in the post's **Translations** tab in **Admin → Newsletter**: open its language with **Edit**, where it's marked **Agent**, check it and choose **Publish**. Once the post is published, the translation reads at `/<language>/newsletter/<post>`. Emails still go out in your site's default language. The **Translations** tab has a prompt to copy under **Ask your agent**, and `save_post_translation` is off until you turn it on in **Admin → Agents**.

Only admins can write and send; viewers can look.
