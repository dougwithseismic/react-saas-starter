/**
 * A time typed by an admin ("1:23", "1:02:03" or "83") as seconds, or null
 * for anything else.
 */
export function readClock(text: string) {
  const value = text.trim();
  if (!value) return null;
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value);
  const parts = value.split(":");
  if (parts.length > 3 || parts.some((part) => !/^\d{1,2}$/.test(part)))
    return null;
  const numbers = parts.map(Number);
  if (numbers.slice(1).some((part) => part > 59)) return null;
  return numbers.reduce((total, part) => total * 60 + part, 0);
}
