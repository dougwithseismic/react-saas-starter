---
title: Product feeds for Meta
summary: Put your store in Meta's catalogue for Facebook and Instagram ads with a product feed, and send the pixel and Conversions API events that match its rows, so catalogue ads, retargeting and return on ad spend work.
section: Growth
updated: 2026-12-02
---

Admin → Store → Feeds makes product feeds for Meta's catalogue: every product on sale, one row per size and colour, at a private address that Commerce Manager fetches on a schedule. The same page connects Meta's pixel and the Conversions API, which send what shoppers do with the same ids as the feed. That match is what lets Meta show the right product in an ad, retarget the people who looked at it and count the sales it brought.

::video{demo="product-feeds" title="Product feeds for Meta"}

## Make a feed

Press **New feed**, give it a name and press **Make feed**. It's built at once and opens on its own page, with:

- **Addresses**: an XML and a CSV address. Paste either into Commerce Manager → Catalogue → Data sources → Data feed → Scheduled feed. Anyone with the address can read the feed, so keep it private: only admins see it, and viewers see it masked. **New address** makes a new one and stops the old one at once; paste the new one into Commerce Manager, or Meta's next fetch fails.
- **Preview**: the first 25 rows exactly as Meta reads them.
- **Products**: every product's place in the feed. **In** has its rows. **Held back** is a product Meta would refuse, with why. **Left out** is a draft, or a product a rule leaves out.
- **Fetches**: each time something read the address, with the name it gave.

The feed builds again within a couple of minutes of any change to a product, a price, stock, a category or the feed itself, so it's always current when Meta fetches it. You can have up to 20 feeds.

## What goes in

Each variant is a row, and its id is its SKU, or its own id when it has none. Variants of a product share an `item_group_id`, so Meta shows them as one product with options. A row carries the title, description, price (and the sale price when the variant has a was-price), availability, condition, link, image, more images, brand, Google category, product type, colour, size, material and pattern, and the variant's GTIN and MPN when you've set them.

Rows Meta would refuse stay out of the feed until they're fixed, so one bad product never stops the rest. A product is held back when it has:

- no image, or an image address that isn't a web address (only the address is checked, not the picture behind it: Meta's own check reports a picture it can't load);
- no price, or a price of zero;
- no description;
- no brand (the site's name is used when the product has none);
- a variant with the same SKU as another, which Meta would keep only one of.

A title longer than Meta's 200 characters is cut and sent, with a note to shorten the template. Sold-out variants go in as "out of stock", which Meta stops advertising; an archived product goes in as archived. Drafts never go in.

**Digital products stay out** unless you opt each one in under **Feed details** and switch on **Digital products** in the feed's rules: Meta's catalogue ads are for things that ship, and may refuse them.

## Rules, templates and labels

- **Rules** choose what goes in: categories (a category takes the ones under it), tags, a lowest and highest price, and only what's in stock.
- **Title** and **Description** templates write each row from placeholders: `{product}`, `{colour}`, `{size}`, `{material}`, `{pattern}`, `{brand}`, `{category}`, `{description}`, and any option's name, such as `{fit}`. A placeholder that's empty drops out with the comma or dash before it, so `{product}, {colour}, {size}` reads "Linen tee, Bone, M", or "Linen tee, M" for a product with no colours.
- **Custom labels** fill Meta's five `custom_label` columns, which you can group products by in product sets and ad reporting. Each can be the same text on every row, the product's top category, a tag by its prefix (`season:` turns `season:summer` into "summer"), a price band ("Under £20", "£20 to £50", "£50 and over") or "bestseller" on your top sellers by units in paid orders over the last 30 days (or the days you pick).

**Save and build** saves the feed and rebuilds it; the preview and the products list change at once.

## Feed details

**Feed details** on a product (from the Products list) sets what Meta asks for that the product page doesn't show: brand, condition, gender, age group, its Google product category, its own title and description templates, and each variant's barcode (GTIN, 8, 12, 13 or 14 digits) and part number (MPN). Every feed uses them.

The **Google categories** card sets a Google product category on each category, by its number or name from Google's list. Products take their category's (or its parent's) unless they have their own.

## Send changes to Meta

Meta fetches the address on its own schedule, at most hourly: set the scheduled feed to fetch hourly so price and stock changes reach it the same hour. Switch on **Send changes to Meta** and price and stock changes reach the catalogue within a few minutes as well, through Meta's batch API: only the rows that changed are sent, and rows that leave the feed are archived in the catalogue, not deleted, so they keep their history and come back as they were. One feed at a time sends changes, and a new feed never does until you switch it on.

The card shows how the last send went, once Meta has worked through it: how many changes it took, and any rows it refused, with its reason. Sending stops and waits for you when:

- **Meta refused the changes**: the card shows what Meta said. Fix it and press **Send again**.
- **A send would archive a large part of the catalogue at once** (more than a fifth of the rows Meta shows, and at least ten): the card says how many, in case a rule or a bulk change left out more than you meant. Fix the feed and it sends on its own, or, if it's right, press **Archive and send**.

When Meta is busy, the card says when it tries again. Meanwhile the address keeps working, so Meta's scheduled fetch still gets the current feed.

If you move **Send changes** to another feed, the first feed's products stay in the catalogue as they were last sent; remove them in Commerce Manager if the new feed doesn't include them.

## The pixel and the Conversions API

With Meta connected, the site sends four events, each from the browser's pixel and from the server with the same event id, so Meta counts the pair once:

| Event | When |
| --- | --- |
| ViewContent | A product page opens (the variant in the address, when there is one) |
| AddToCart | An item goes into the cart |
| InitiateCheckout | Checkout opens |
| Purchase | Stripe confirms the order is paid, once per order |

Their product ids are the feed's ids, with the prices and quantities the server works out from its own records, never what the browser says. **Purchase is sent only when Stripe confirms the payment**, never from the browser alone; the thank-you page's pixel sends the server's event once the order is paid.

**Meta needs a visitor's yes.** Set the [cookie banner](/docs/cookie-banner) to ask for consent (opt-in): nothing goes to Meta for a visitor until they say yes, no pixel loads and the server sends nothing, Purchase included. With the banner off, or only showing a notice, nobody has said yes, so Meta stays off for everyone; the Events page says so. With the banner asking only where the law expects it, visitors it doesn't ask count as a yes. The pixel runs on your site, the cart and checkout, never in the app or the admin, and never for your own staff, someone acting as another account or a preview link. If a visitor takes back their yes, Meta's cookies are deleted and the page reloads without the pixel. Server events go even when an ad blocker stops the pixel, which is what the Conversions API is for.

The server sends what Meta uses to match a visitor to an account: a hashed visitor id, their IP address and browser, Meta's click id and cookie, and for Purchase the buyer's email, phone and country, hashed. They're deleted once the event is sent or given up on. Events Meta can't take right now are tried again over the next 8 hours or so; the Events page shows any that failed and why. If Meta refuses the access token (it expired, or lost a permission), sending pauses with every event kept: the Events page says what Meta said. A new token on the server sends straight away; after fixing the token's permissions in Meta, press **Try again now**.

If your site has its own Content Security Policy in [Headers and files](/docs/headers-and-files), allow `connect.facebook.net` and `www.facebook.com` for the pixel.

## Events

**Events** (from the Feeds page) shows whether the pixel, the Conversions API and catalogue updates are on, and the server settings each still needs, and warns when the cookie banner doesn't ask for consent, with a link to its settings. Below that:

- **Test event code**: paste the code from Events Manager → Test events, and new events show there as they arrive. They still count as real events, so take it off when you're done.
- **Limited Data Use**: asks Meta to limit how it uses events, by the visitor's location, for US state privacy laws such as California's. It's on until you switch it off.
- **Recent events**: the last 50, with what happened to each.

## Connect Meta

Feeds work without connecting anything: paste the address into Commerce Manager. The pixel, the server's events and sending changes need three settings on the server (see [Deploy to Railway](/docs/deploy-to-railway)):

| Setting | Where it comes from | Turns on |
| --- | --- | --- |
| `META_DATASET_ID` | Events Manager → your dataset (pixel) → its id | The pixel |
| `META_CAPI_ACCESS_TOKEN` | Events Manager → your dataset → Settings → Conversions API → Generate access token | Server events, and with the catalogue id, sending changes |
| `META_CATALOG_ID` | Commerce Manager → your catalogue → Settings | Sending changes to the catalogue |

Then, in Meta:

1. Create a dataset (pixel) in Events Manager, and generate its Conversions API token.
2. Create a catalogue in Commerce Manager, add the feed's address as a scheduled data feed, and connect the catalogue to the dataset under Catalogue → Events.
3. Verify your domain in Business settings → Brand safety → Domains.
4. Put a test event code on the Events page, view a product and add it to the cart on your site, and check both events arrive in Test events, marked as deduplicated.

Until they're set, the pixel and server events stay off and nothing is sent; the Feeds page says what's missing. The token never reaches the browser or the admin.

## Agents

Connected agents can read a feed's health with `feed_health` and whether events are flowing with `events_status`. With the writing tools switched on in Admin → Agent tools, `create_feed` makes a feed and `update_feed_rules` changes its rules, templates and labels; switching on **Send changes to Meta**, and sending again after it stopped, stays with an admin. See [Agents and the API](/docs/agents-and-the-api).

Every change to a feed, a product's or category's feed details and the Meta settings, and each send again, is in the audit log.
