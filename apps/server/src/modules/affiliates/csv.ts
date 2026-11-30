// A CSV cell. Text a spreadsheet would run as a formula is prefixed with an
// apostrophe, since names and websites come from applicants.
export function csvCell(value: string | number | boolean | null) {
  if (value === null) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
