---
title: Running the content roadmap
summary: Where each step of the content roadmap lives in Admin, and the monthly checks for Search Console and for whether assistants name the product.
area: Operate
order: 33
---

## What it does

`docs/content-roadmap.md` is the method: a business sells what it knows once four foundations
hold, in order (worth finding, the means, being found, value at every step), and the first weak
one is the constraint. `docs/content-roadmap-checklist.md` lists what the starter gives a product
for each. This page is the operator's side: which Admin screen does each job, and the checks to run
every month.

## The roadmap in Admin

| Foundation | The job | Where |
| --- | --- | --- |
| Worth finding | Answer one buyer question per page | Admin → Answers (new answer, Markdown with a live preview, next step at the foot) |
| Worth finding | Compare yourself honestly | Admin → Pages, the Comparison and Alternatives blocks ([Comparisons and case studies](comparisons-and-case-studies)) |
| Worth finding | Prove it with a customer | Admin → Pages, the Customer story block; it can't publish until "Client approved" is on |
| The means | Pages crawlers and assistants can read | Automatic: every published page is served as HTML ([Search engines and assistants](seo-and-crawlers)) |
| The means | Rename without breaking links | Change the slug in Admin → Pages or Admin → Answers; the old address answers 301. Admin → Site settings lists the page redirects |
| The means | Title, description, share image, verification | Admin → Site settings, and each page's settings in the editor |
| Being found | Topics and authors with their own pages | Admin → Answers → Topics and Authors |
| Being found | Feeds | `/answers/rss.xml` and `/changelog/rss.xml`, advertised in each page's head |
| Being found | Sitemap, robots, `llms.txt` | Automatic from what's published; extra robots lines in Admin → Site settings |
| Value at every step | Capture an email | Admin → Pages, the Email signup and Gated download blocks; subscribers in Admin → Audience |
| Value at every step | Take an enquiry | The contact page form; enquiries in Admin → Audience → Enquiries |
| Value at every step | Give something useful | The free tools at `/tools` ([Free tools](free-tools)) and the Book a call block |
| Measure it | Which pages bring customers | Admin → Analytics → Content: new visitors, went on, exits, sign-ups and paying customers per first page, and the funnel for one page |
| Measure it | Where one customer came from | Admin → Users or Organisations, open one: the First touch panel |
| Measure it | What to fix next | Admin → Analytics → Content, sort by "Needs a look": stale pages (no change in 180 days) and falling ones (new visitors halved against the window before) |

## Monthly checks

### 1. Search Console

Verify the domain once, by either route:

- **Meta tag** (the site only). In Search Console add a URL-prefix property for the site's
  address, choose "HTML tag", copy the tag and paste it into Admin → Site settings → Google Search
  Console. Every page then carries it. Click Verify.
- **DNS** (the whole domain, every subdomain and protocol; recommended). Add a Domain property,
  copy the `google-site-verification=…` TXT value, and add a TXT record with that value on the
  domain's root (`@`) at your DNS host. On Cloudflare: DNS → Records → Add record → Type TXT,
  Name `@`, Content the value, TTL Auto. Click Verify in Search Console; it can take a few minutes
  to an hour. Leave the record in place: removing it unverifies the property.

Then submit `https://<your domain>/sitemap.xml` under Sitemaps. Each month, read Performance →
Search results by page and compare it with Admin → Analytics → Content: a page with impressions
but few clicks needs a better title and description; a page with clicks but no sign-ups needs a
better next step.

### 2. Do assistants name the product?

Buyers ask ChatGPT, Claude, Gemini and Perplexity before they search. Once a month, ask each the
same questions in a fresh chat with no memory or custom instructions, and keep the answers:

1. "What's the best way to <the job your product does> for <your buyer>?"
2. "What are the alternatives to <your best-known competitor>?"
3. "<Your product> vs <competitor>: which should I pick?"
4. "Is <your product> any good?"
5. One question per answer page you most want to win, asked the way a buyer would.

Record per assistant and question: whether the product is named, where in the list, whether what
it says is right, and which pages it cites. A shared sheet with one row per month is enough.

What to do with it:

- **Not named:** the topic needs an answer page or a comparison that states the plain answer in its
  first paragraph. Check the page is in `llms.txt` and the sitemap, and that robots lets GPTBot,
  OAI-SearchBot, ClaudeBot and PerplexityBot in (the default).
- **Named but wrong:** fix the page it cites, or publish one that says it plainly; assistants pick
  up changes as they recrawl, usually within weeks.
- **Named and right:** note which page it cited and give that page a stronger next step.

## Check it

- Every row in the table above opens the screen it names.
- `curl -s https://<domain>/changelog/rss.xml | head` returns RSS; the changelog page's head has a
  `rel="alternate"` link to it.
- Renaming a published answer in Admin → Answers and loading its old address answers 301 to the
  new one.
