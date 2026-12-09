/*
 * QR codes for short links (PRD 148): drawn here as SVG in the site's ink
 * (or a colour that passes the contrast check), with the site's mark in the
 * middle at the highest error correction, square, rounded or dot modules,
 * three eye styles and an optional frame with a call to action. PNGs are
 * the SVG drawn by resvg; the print sheet is a PDF of the code with the
 * short link under it. Every code is read back with a decoder before it's
 * offered, so a design that won't scan is refused rather than printed.
 */
import { deflateSync } from "node:zlib";
import {
  type QrDesign,
  type QrSheetSize,
  qrDesignProblems,
  qrSheetSizes,
} from "@repo/contracts";
import encodeQR from "qr";
import decodeQR from "qr/decode.js";
import { body, loadFonts } from "../seo/og.js";

/** Modules of quiet zone around the code: the standard's four. */
const quiet = 4;
/** The logo's box, as a share of the code's width; high EC recovers it. */
const logoShare = 0.22;
/** The frame's band under the code, as a share of the code's width. */
const bandShare = 0.2;

export type QrArt = {
  /** The design's colour resolved: its own, else the site's ink. */
  color: string;
  background: string;
  /** The image for the middle, as a PNG data address, or null for none. */
  logo: string | null;
};

const escapeXml = (value: string) =>
  value.replace(
    /[<>&"']/g,
    (char) =>
      ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[
        char
      ] ?? char,
  );

const round = (value: number) => Math.round(value * 1000) / 1000;

/** Whether a module is part of one of the three eyes (finder patterns). */
function inEye(row: number, col: number, size: number) {
  const near = (value: number) => value < 7;
  const far = (value: number) => value >= size - 7;
  return (
    (near(row) && near(col)) ||
    (near(row) && far(col)) ||
    (far(row) && near(col))
  );
}

/** One eye, its top-left corner at (x, y) in modules. */
function eyePath(x: number, y: number, style: QrDesign["eyes"]) {
  if (style === "circle") {
    const cx = x + 3.5;
    const cy = y + 3.5;
    const ring = (r: number) =>
      `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`;
    return { outer: `${ring(3.5)}${ring(2.5)}`, inner: ring(1.5) };
  }
  const rect = (x0: number, y0: number, side: number, radius: number) => {
    if (!radius) return `M${x0} ${y0}h${side}v${side}h${-side}Z`;
    const r = radius;
    const s = side - 2 * r;
    return `M${x0 + r} ${y0}h${s}a${r} ${r} 0 0 1 ${r} ${r}v${s}a${r} ${r} 0 0 1 ${-r} ${r}h${-s}a${r} ${r} 0 0 1 ${-r} ${-r}v${-s}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
  };
  const rounded = style === "rounded";
  return {
    outer: `${rect(x, y, 7, rounded ? 2 : 0)}${rect(x + 1, y + 1, 5, rounded ? 1.4 : 0)}`,
    inner: rect(x + 2, y + 2, 3, rounded ? 0.9 : 0),
  };
}

/** The modules' path: squares, rounded squares or dots. */
function modulesPath(
  matrix: boolean[][],
  style: QrDesign["dots"],
  skip: (row: number, col: number) => boolean,
) {
  const size = matrix.length;
  const parts: string[] = [];
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++) {
      if (!matrix[row]?.[col] || skip(row, col)) continue;
      const x = col + quiet;
      const y = row + quiet;
      if (style === "dots") {
        const r = 0.45;
        parts.push(
          `M${round(x + 0.5 - r)} ${y + 0.5}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`,
        );
      } else if (style === "rounded") {
        const r = 0.3;
        const s = 1 - 2 * r;
        parts.push(
          `M${round(x + r)} ${y}h${s}a${r} ${r} 0 0 1 ${r} ${r}v${s}a${r} ${r} 0 0 1 ${-r} ${r}h${-s}a${r} ${r} 0 0 1 ${-r} ${-r}v${-s}a${r} ${r} 0 0 1 ${r} ${-r}Z`,
        );
      } else parts.push(`M${x} ${y}h1v1h-1Z`);
    }
  return parts.join("");
}

/** A line of text as glyph paths (Geist), so it draws the same anywhere. */
async function textSvg(
  text: string,
  { color, width, height }: { color: string; width: number; height: number },
) {
  const [{ default: satori }, fonts] = await Promise.all([
    import("satori"),
    loadFonts(),
  ]);
  // Drawn at 20 px a module; the paths scale with the code.
  const scale = 20;
  const px = {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
  const svg = await satori(
    {
      type: "div",
      props: {
        style: {
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: body,
          fontWeight: 500,
          fontSize: Math.round(px.height * 0.5),
          letterSpacing: "0.01em",
          color,
          whiteSpace: "nowrap",
        },
        children: text,
      },
    } as never,
    { ...px, fonts },
  );
  return { svg, ...px };
}

/** Nests a whole SVG document inside another at (x, y), width × height. */
function nest(
  svg: string,
  box: { x: number; y: number; width: number; height: number },
) {
  return svg.replace(
    /^<svg[^>]*?viewBox="([^"]+)"[^>]*>/,
    (_match, viewBox: string) =>
      `<svg x="${round(box.x)}" y="${round(box.y)}" width="${round(box.width)}" height="${round(box.height)}" viewBox="${viewBox}">`,
  );
}

export type DrawnQr = {
  svg: string;
  /** In modules, quiet zone and frame included. */
  width: number;
  height: number;
};

/**
 * A link's QR code as SVG. `content` is what it holds (the short link with
 * the scan marker); `art` resolves the design's colour and logo.
 */
export async function drawQr(
  content: string,
  design: QrDesign,
  art: QrArt,
): Promise<DrawnQr> {
  // The encoder wants a border of at least one module; it's cut off
  // here and the quiet zone drawn as the design needs.
  const matrix = encodeQR(content, "raw", { ecc: "high", border: 1 })
    .slice(1, -1)
    .map((row) => row.slice(1, -1));
  const size = matrix.length;
  const side = size + quiet * 2;
  const logoSide = art.logo ? Math.ceil(size * logoShare) | 1 : 0;
  const logoStart = Math.floor((size - logoSide) / 2);
  const underLogo = (row: number, col: number) =>
    logoSide > 0 &&
    row >= logoStart - 1 &&
    row < logoStart + logoSide + 1 &&
    col >= logoStart - 1 &&
    col < logoStart + logoSide + 1;
  const band = design.frame ? Math.round(side * bandShare) : 0;
  const height = side + band;
  const color = escapeXml(art.color);
  const background = escapeXml(art.background);
  const parts: string[] = [
    `<rect width="${side}" height="${height}" fill="${background}"${design.frame ? ` rx="${round(side * 0.04)}"` : ""}/>`,
    `<path fill="${color}" d="${modulesPath(matrix, design.dots, (row, col) => inEye(row, col, size) || underLogo(row, col))}"/>`,
  ];
  for (const [x, y] of [
    [quiet, quiet],
    [quiet + size - 7, quiet],
    [quiet, quiet + size - 7],
  ] as const) {
    const eye = eyePath(x, y, design.eyes);
    parts.push(
      `<path fill="${color}" fill-rule="evenodd" d="${eye.outer}"/>`,
      `<path fill="${color}" d="${eye.inner}"/>`,
    );
  }
  if (art.logo) {
    const at = quiet + logoStart;
    parts.push(
      `<image x="${at}" y="${at}" width="${logoSide}" height="${logoSide}" preserveAspectRatio="xMidYMid meet" href="${art.logo}"/>`,
    );
  }
  if (design.frame) {
    const inset = quiet / 2;
    const bandY = side - quiet / 2;
    const bandHeight = band - quiet / 2 + quiet / 4;
    parts.push(
      `<rect x="0.5" y="0.5" width="${side - 1}" height="${height - 1}" rx="${round(side * 0.04)}" fill="none" stroke="${color}" stroke-width="1"/>`,
      `<rect x="${inset}" y="${round(bandY)}" width="${side - inset * 2}" height="${round(bandHeight)}" rx="${round(bandHeight * 0.3)}" fill="${color}"/>`,
    );
    const text = await textSvg(design.frame, {
      color: art.background,
      width: side - inset * 2,
      height: bandHeight,
    });
    parts.push(
      nest(text.svg, {
        x: inset,
        y: bandY,
        width: side - inset * 2,
        height: bandHeight,
      }),
    );
  }
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${height}" shape-rendering="geometricPrecision">${parts.join("")}</svg>`,
    width: side,
    height,
  };
}

/** The SVG with a size, for a download that opens at a sensible size. */
export function sized(drawn: DrawnQr, width: number) {
  const height = Math.round((width * drawn.height) / drawn.width);
  return drawn.svg.replace(
    /^<svg /,
    `<svg width="${width}" height="${height}" `,
  );
}

async function render(svg: string, width: number) {
  const { Resvg } = await import("@resvg/resvg-js");
  return new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    font: { loadSystemFonts: false },
  }).render();
}

/** The code as a PNG, `width` pixels wide. */
export async function qrPng(drawn: DrawnQr, width: number) {
  return (await render(drawn.svg, width)).asPng();
}

/** What a drawn code reads as, from a 512 px render; null if it doesn't. */
export async function readBack(drawn: DrawnQr) {
  const image = await render(drawn.svg, 512);
  try {
    return decodeQR({
      width: image.width,
      height: image.height,
      data: new Uint8Array(image.pixels),
    });
  } catch {
    return null;
  }
}

/**
 * Why a code won't scan: the design's own problems (contrast, a missing
 * image), then whether it reads back as its content.
 */
export async function scanProblems(
  drawn: DrawnQr,
  content: string,
  design: QrDesign,
  ink: string,
) {
  const problems = qrDesignProblems(design, ink);
  if (problems.length > 0) return problems;
  if ((await readBack(drawn)) !== content)
    return [
      "Phones can't read this design. Try square modules, a darker colour or no image in the middle.",
    ];
  return [];
}

/* The print sheet ----------------------------------------------------- */

/** 300 dots per inch, in dots per millimetre. */
const dotsPerMm = 300 / 25.4;

/**
 * A one-page PDF: the code centred on A6, A5 or A4 with the short link
 * under it. The page is drawn at 300 dpi and kept lossless (Flate), so the
 * modules print sharp. Hand-written, as the certificates' PDF is.
 */
export async function qrSheet(
  drawn: DrawnQr,
  input: { size: QrSheetSize; url: string; color: string; title: string },
) {
  const paper = qrSheetSizes[input.size];
  const codeHeight = (paper.code * drawn.height) / drawn.width;
  const textHeight = paper.code * 0.09;
  const gap = paper.code * 0.06;
  const top = (paper.height - (codeHeight + gap + textHeight)) / 2;
  const left = (paper.width - paper.code) / 2;
  const label = await textSvg(input.url.replace(/^https?:\/\//, ""), {
    color: input.color,
    width: paper.code * 1.2,
    height: textHeight,
  });
  const page = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${paper.width} ${paper.height}">`,
    `<rect width="${paper.width}" height="${paper.height}" fill="#ffffff"/>`,
    nest(drawn.svg, {
      x: left,
      y: top,
      width: paper.code,
      height: codeHeight,
    }),
    nest(label.svg, {
      x: (paper.width - paper.code * 1.2) / 2,
      y: top + codeHeight + gap,
      width: paper.code * 1.2,
      height: textHeight,
    }),
    "</svg>",
  ].join("");
  const pixels = await render(page, Math.round(paper.width * dotsPerMm));
  const rgb = Buffer.alloc(pixels.width * pixels.height * 3);
  const rgba = pixels.pixels;
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i] ?? 255;
    rgb[j + 1] = rgba[i + 1] ?? 255;
    rgb[j + 2] = rgba[i + 2] ?? 255;
  }
  return imagePdf({
    image: deflateSync(rgb, { level: 9 }),
    width: pixels.width,
    height: pixels.height,
    pageWidth: (paper.width / 25.4) * 72,
    pageHeight: (paper.height / 25.4) * 72,
    title: input.title,
  });
}

function pdfText(text: string) {
  if (/^[\x20-\x7e]*$/.test(text))
    return `(${text.replace(/[\\()]/g, (char) => `\\${char}`)})`;
  const units: string[] = ["FEFF"];
  for (let i = 0; i < text.length; i++)
    units.push(text.charCodeAt(i).toString(16).padStart(4, "0"));
  return `<${units.join("")}>`;
}

function imagePdf(input: {
  image: Buffer;
  width: number;
  height: number;
  pageWidth: number;
  pageHeight: number;
  title: string;
}) {
  const w = round(input.pageWidth);
  const h = round(input.pageHeight);
  const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
  const objects: (string | Buffer)[][] = [
    ["<< /Type /Catalog /Pages 2 0 R >>"],
    ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
    [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
    ],
    [
      `<< /Type /XObject /Subtype /Image /Width ${input.width} /Height ${input.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${input.image.length} >>\nstream\n`,
      input.image,
      "\nendstream",
    ],
    [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
    [`<< /Title ${pdfText(input.title)} /Producer (Short links) >>`],
  ];
  const parts: Buffer[] = [
    Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1"),
  ];
  let offset = parts[0]?.length ?? 0;
  const offsets: number[] = [];
  objects.forEach((pieces, index) => {
    offsets.push(offset);
    const chunk = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`, "latin1"),
      ...pieces.map((piece) =>
        typeof piece === "string" ? Buffer.from(piece, "latin1") : piece,
      ),
      Buffer.from("\nendobj\n", "latin1"),
    ]);
    parts.push(chunk);
    offset += chunk.length;
  });
  const xref = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n `),
    "trailer",
    `<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>`,
    "startxref",
    String(offset),
    "%%EOF",
    "",
  ].join("\n");
  parts.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(parts);
}
