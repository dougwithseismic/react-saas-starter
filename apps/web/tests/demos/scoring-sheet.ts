/*
 * The free lesson's picture: the oat milk brand's scoring table from the
 * first sample lesson's worked example, drawn as a spreadsheet with a SUM
 * in the selected total, and saved as
 * apps/web/public/site/course-scoring-sheet.webp, which the lesson's
 * Markdown shows. It reads the table from the lesson's copy, so after
 * changing a score in course-copy.ts, draw it again:
 *
 *   pnpm --filter @repo/web exec tsx tests/demos/scoring-sheet.ts
 */
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { sampleCourse } from "@repo/contracts";

const out = new URL(
  "../../public/site/course-scoring-sheet.webp",
  import.meta.url,
);
/** The worked example's table: the first one after this heading. */
const heading = "### The oat milk brand";

function exampleTable() {
  const lesson = sampleCourse.modules[0]?.lessons[0];
  const article = Object.values(lesson?.content ?? {}).find(
    (node) => node.type.resolvedName === "Article",
  );
  const markdown = String(article?.props.markdown ?? "");
  const lines = markdown.slice(markdown.indexOf(heading)).split("\n");
  const start = lines.findIndex((line) => line.startsWith("|"));
  const end = lines.findIndex(
    (line, index) => index > start && !line.startsWith("|"),
  );
  const rows = lines
    .slice(start, end)
    .map((line) =>
      line
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.trim()),
    )
    .filter((cells) => !cells.every((cell) => /^-+$/.test(cell)));
  if (markdown.indexOf(heading) < 0 || rows.length < 3)
    throw new Error(`No table after "${heading}" in the first lesson`);
  return rows;
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

function sheet(rows: string[][]) {
  const columns = "ABCDEFGHIJ".slice(0, rows[0]?.length ?? 0).split("");
  const last = columns.at(-1) ?? "G";
  // The top total is the selected cell, its SUM in the formula bar.
  const totals = rows.slice(1).map((row) => Number(row.at(-1)));
  const top = totals.indexOf(Math.max(...totals)) + 2;
  const formula = `=SUM(B${top}:${columns.at(-2)}${top})`;
  const body = rows
    .map(
      (row, r) =>
        `<tr><th class="${r + 1 === top ? "on" : ""}">${r + 1}</th>${row
          .map((cell, c) => {
            const kind = [
              r === 0 ? "head" : "",
              c > 0 && r > 0 ? "num" : "",
              r + 1 === top && c === row.length - 1 ? "picked" : "",
            ].join(" ");
            return `<td class="${kind.trim()}">${escapeHtml(cell)}</td>`;
          })
          .join("")}</tr>`,
    )
    .join("");
  return `<!doctype html><html><head><style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #fff; font: 14px/1 Arial, Helvetica, sans-serif; color: #202124; }
  .sheet { width: 760px; border: 1px solid #dadce0; border-radius: 8px; overflow: hidden; }
  .bar { display: flex; align-items: center; height: 36px; border-bottom: 1px solid #dadce0; background: #fff; }
  .name { width: 72px; height: 100%; display: flex; align-items: center; padding-left: 12px; border-right: 1px solid #dadce0; font-weight: 600; }
  .fx { padding: 0 10px; color: #80868b; font-style: italic; font-family: Georgia, serif; border-right: 1px solid #dadce0; height: 100%; display: flex; align-items: center; }
  .formula { padding-left: 10px; font-family: Menlo, Consolas, monospace; font-size: 13px; }
  table { border-collapse: collapse; width: 100%; table-layout: fixed; }
  th, td { height: 34px; border: 1px solid #e2e3e3; padding: 0 10px; white-space: nowrap; overflow: hidden; }
  thead th, tbody th { background: #f8f9fa; color: #5f6368; font-weight: 400; font-size: 12px; text-align: center; }
  thead th { height: 24px; }
  tbody th { width: 40px; }
  th.on { background: #d3e3fd; color: #041e49; font-weight: 600; }
  td.head { font-weight: 700; background: #fff; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  td.head.num { text-align: right; }
  td:last-child:not(.head) { font-weight: 700; }
  td.picked { outline: 2px solid #1a73e8; outline-offset: -2px; background: #e8f0fe; }
  col.segment { width: 214px; }
  col.wide { width: 120px; }
  .tabs { height: 34px; display: flex; align-items: center; gap: 4px; padding-left: 52px; background: #f8f9fa; border-top: 1px solid #dadce0; font-size: 13px; }
  .tab { padding: 8px 14px; background: #fff; color: #0b57d0; font-weight: 600; border-radius: 0 0 6px 6px; box-shadow: 0 1px 2px rgb(0 0 0 / 0.12); }
</style></head><body><div class="sheet">
  <div class="bar"><span class="name">${last}${top}</span><span class="fx">fx</span><span class="formula">${formula}</span></div>
  <table>
    <colgroup><col style="width:40px">${rows[0]
      ?.map((cell, c) =>
        c === 0
          ? '<col class="segment">'
          : cell.length > 8
            ? '<col class="wide">'
            : "<col>",
      )
      .join("")}</colgroup>
    <thead><tr><th></th>${columns
      .map(
        (column) => `<th class="${column === last ? "on" : ""}">${column}</th>`,
      )
      .join("")}</tr></thead>
    <tbody>${body}</tbody>
  </table>
  <div class="tabs"><span class="tab">Segments</span></div>
</div></body></html>`;
}

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
      deviceScaleFactor: 2,
    });
    await page.setContent(sheet(exampleTable()));
    const png = await page.locator(".sheet").screenshot({ type: "png" });
    // Chromium writes the WebP: the picture's pixels, at the site's quality.
    const webp = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext("2d")?.drawImage(image, 0, 0);
      return canvas.toDataURL("image/webp", 0.9).split(",")[1] ?? "";
    }, png.toString("base64"));
    await writeFile(out, Buffer.from(webp, "base64"));
    console.log(`Wrote ${out.pathname}`);
  } finally {
    await browser.close();
  }
}

await main();
