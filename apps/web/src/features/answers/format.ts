// Dates in UTC so the server and the browser print the same day.
const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "3 Nov 2026" */
export const formatDay = (iso: string) => day.format(new Date(iso));

/** Updated on a later day than it was published. */
export const updatedLater = (publishedAt: string, updatedAt: string) =>
  formatDay(updatedAt) !== formatDay(publishedAt) &&
  new Date(updatedAt) > new Date(publishedAt);

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;
