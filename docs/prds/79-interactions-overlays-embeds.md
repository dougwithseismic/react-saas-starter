# PRD 79: Interactions, overlays and embeds

## Goal

Framer's effects panel (hover, press, appear, scroll, loop), overlays, lightboxes, slideshows and
embeds are what make its sites feel alive. We have appear/scroll motion presets but no editable
hover/press, no overlays and no embeds.

## Locked decisions

- **States**: Hover and Pressed style buckets editable in the Style panel with a transition
  (duration, easing, spring); the model's `hover` bucket already exists.
- **Overlays**: a modal, drawer or banner made of primitives, opened by a click on any layer, on
  exit intent, after N seconds, after scrolling X%, or by PRD 61's country triggers; frequency caps
  per visitor; can hold a Form (PRD 73) — popups that capture leads, measured by the analytics
  registry and testable.
- **Lightbox** on images and galleries; a generic **Slideshow/Carousel** primitive (autoplay,
  arrows, dots, drag, loop); **Tabs** and **Accordion** primitives.
- **Embeds**: YouTube and Vimeo (privacy-enhanced, poster first), Loom, Google Maps, and an HTML
  embed in a sandboxed iframe (admins only, allowed in `isSafeUrl` by a strict per-provider list).
- **Scroll effects**: transform on scroll (move, scale, rotate, opacity) and parallax on any
  primitive, honouring reduced motion.

## Parts

Split 2026-11-30 so each ships on its own:

- **Part A: content primitives.** Embeds (YouTube and Vimeo privacy-enhanced with a poster first,
  Loom, Google Maps, and an admin-only HTML embed in a sandboxed iframe), Tabs, Accordion, a
  Slideshow/Carousel, and a lightbox on images.
- **Part B: states and scroll.** Hover and Pressed styles with transitions, and transform on
  scroll and parallax.
- **Part C: overlays.** Modals, drawers and banners with triggers, frequency caps and forms.

## Acceptance criteria

- WHEN a button has a Hover state THEN the live site SHALL animate to it on hover.
- WHEN an exit-intent overlay with a form is published THEN a desktop visitor moving to leave SHALL
  see it once per the frequency cap, and submissions SHALL carry the overlay as their source.
- WHEN a YouTube URL is pasted in a Video embed THEN the page SHALL show a poster that loads the
  player on click.

## Implementation Notes

(after shipping)
