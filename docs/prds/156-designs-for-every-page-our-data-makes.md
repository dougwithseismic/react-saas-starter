# PRD 156: Designs for every page our data makes

## Goal

The user, 2026-12-10: "Just in general, we should have this dynamic setup where, for everything
that we have, like an event or whatever, maybe we can dynamically get these into the page
builders and generate, because that would be a really strong offering."

PRD 155 gives events fields, a previewed event and several designs. Done here means the same
three things for every other page the product makes from its own data, so a buyer of the starter
designs all of them the same way:

- **Products and categories** (`store/product`, `store/category`): product fields (name, price,
  compare-at price, images, description, variants' range, stock, rating), a design per product
  or per category, Previewing a product.
- **Courses** (the course's sales page): title, summary, cover, lessons count, length, price,
  instructor.
- **Booking types** (`/book/<slug>`): name, length, price, host, location.
- **Posts** (the blog post page): title, excerpt, cover, author's name, photo and bio, date,
  reading time, tags. Authors are the user's example ("Maybe those authors").

## Locked decisions

- The PRD 155 registry grows a source per item; nothing new in the editor beyond the source's
  name in Previewing and Insert field.
- Each source's lists (a product's images, a course's lessons, a post's tags) are blocks, as
  hosts and the agenda are for events.
- A source gets per-item designs only where a buyer would want them (products, courses);
  categories, booking types and posts get one design each.

## Parts

Thin until PRD 155 part C is live. One part per source, in the order: products and categories,
posts and authors, courses, booking types.

## Implementation notes
