/*
 * The site's mark: a disc in the current colour round a small square. The
 * header draws it beside the site's name (blocks/nav.tsx), and so do the
 * app's own screens that carry the site's brand (the sign-in pages,
 * features/auth/brand.tsx), so a visitor sees one mark all the way through.
 * It has no styles of its own beyond its shape: `className` sizes the disc,
 * `hole` sizes and colours the square.
 */
export function SiteMark({
  className = "size-[22px]",
  hole,
}: {
  className?: string;
  /** The square's size, corner and colour (the surface behind the mark). */
  hole: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full bg-current ${className}`}
    >
      <span className={hole} />
    </span>
  );
}
