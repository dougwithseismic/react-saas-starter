/*
 * Certificates of completion (PRD 99, part B2). A student who has
 * completed every lesson published now, on a course with certificates on,
 * asks for theirs from the completion screen; it's issued once per enrolment, with what it says kept
 * as it was. Its id is its public link: 16 random bytes, so a link can't be
 * guessed, and nothing in it leads to another student's. Anyone with the
 * link sees the page, the PDF and the image, which carry the name on it, the
 * course, its teachers, the dates and the site, never an email or an
 * account's id.
 *
 * The PDF and the image are drawn the way share cards are (seo/og.ts):
 * satori lays the certificate out, resvg draws it, and the PDF wraps a JPEG
 * of it in a one-page document with a link to the certificate's page, so
 * no PDF library is needed.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  certificateDate,
  certificateLimits,
  certificatePath,
  courseLimits,
  coursePath,
  formatMinutes,
  lessonCount,
  type PublicCertificate,
  siteDefaults,
} from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";
import { body, box, clip, display, loadFonts, palette } from "../seo/og.js";

const { courseCertificates, courses, siteSettings } = schema;

/** A new certificate's id and link: 16 random bytes in base64url. */
export const newCertificateId = () => randomBytes(16).toString("base64url");

/** The site that issued a certificate: its name and address. */
export type CertificateSite = { name: string; url: string };

/**
 * The site's saved name, for a server without the site's own identity
 * (which falls back to the home page's title, as share cards do).
 */
export async function savedSiteName(db: Database) {
  const [saved] = await db
    .select({ name: siteSettings.name })
    .from(siteSettings)
    .limit(1);
  return saved?.name?.trim() || siteDefaults.name;
}

/** A certificate as anyone with its link sees it, or null. */
export async function publicCertificate(
  db: Database,
  id: string,
  site: () => Promise<CertificateSite>,
): Promise<PublicCertificate | null> {
  const [row] = await db
    .select({
      certificate: courseCertificates,
      slug: courses.slug,
      status: courses.status,
    })
    .from(courseCertificates)
    .innerJoin(courses, eq(courses.id, courseCertificates.courseId))
    .where(eq(courseCertificates.id, id));
  if (!row) return null;
  const { certificate } = row;
  return {
    id: certificate.id,
    name: certificate.name,
    course: {
      title: certificate.courseTitle,
      path: row.status === "published" ? coursePath(row.slug) : null,
    },
    teachers: certificate.teachers,
    lessons: certificate.lessons,
    minutes: certificate.minutes,
    completedAt: certificate.completedAt.toISOString(),
    issuedAt: certificate.issuedAt.toISOString(),
    site: await site(),
  };
}

/* Drawing ---------------------------------------------------------------- */

// A4 landscape, in CSS pixels (96 per inch); the PDF page is in points.
const page = { width: 1123, height: 794 };
const pdfPage = { width: 842, height: 595 };
const paper = "#fbfaf7";
const ink = palette.neutral;
const muted = "#5c5c5c";

/** "example.com/certificates/…", for the line that says where to check it. */
const shortLink = (certificate: PublicCertificate) =>
  `${certificate.site.url.replace(/^https?:\/\//, "")}${certificatePath(certificate.id)}`;

/**
 * The name's size: the longer it is, the smaller, so the whole of the
 * longest name allowed fits in three lines (never cut short).
 */
export const nameSize = (name: string) =>
  name.length > 90
    ? 40
    : name.length > 60
      ? 46
      : name.length > 36
        ? 56
        : name.length > 22
          ? 72
          : 88;

function certificateTree(certificate: PublicCertificate) {
  // Whole, as long as they're allowed to be: they wrap, and get smaller.
  const name = clip(certificate.name, certificateLimits.name);
  const title = clip(certificate.course.title, courseLimits.title);
  const titleSize = title.length > 70 ? 28 : title.length > 40 ? 34 : 40;
  const length = [
    certificate.lessons ? lessonCount(certificate.lessons) : "",
    formatMinutes(certificate.minutes),
  ]
    .filter(Boolean)
    .join(" · ");
  const teachers = certificate.teachers.length
    ? `Taught by ${certificate.teachers.join(", ")}`
    : "";
  const small = { fontSize: 15, color: muted, lineHeight: 1.4 };
  const label = {
    fontSize: 12,
    letterSpacing: 2,
    textTransform: "uppercase",
    color: muted,
  };
  return box(
    {
      width: page.width,
      height: page.height,
      padding: 28,
      background: paper,
      fontFamily: body,
      color: ink,
    },
    box(
      {
        flex: 1,
        flexDirection: "column",
        justifyContent: "space-between",
        border: `2px solid ${ink}`,
        padding: "40px 56px 32px",
      },
      [
        // The issuer: the site's mark and name, as on its share cards.
        box({ justifyContent: "space-between", alignItems: "center" }, [
          box({ alignItems: "center", gap: 14 }, [
            box(
              {
                width: 34,
                height: 34,
                borderRadius: 999,
                background: palette.neutral,
                alignItems: "center",
                justifyContent: "center",
              },
              box({
                width: 12,
                height: 12,
                borderRadius: 3,
                background: palette.offWhite,
              }),
            ),
            box(
              {
                fontSize: 26,
                fontWeight: 500,
                lineHeight: 1,
                letterSpacing: -0.5,
              },
              clip(certificate.site.name, 40),
            ),
          ]),
          box(label, "Certificate of completion"),
        ]),
        box({ flexDirection: "column", alignItems: "center", gap: 18 }, [
          box({ ...small, fontSize: 18 }, "This certifies that"),
          box(
            {
              fontFamily: display,
              fontSize: nameSize(name),
              lineHeight: 1.05,
              textAlign: "center",
              justifyContent: "center",
              maxWidth: 940,
              // A name without spaces breaks rather than run off the page.
              wordBreak: "break-word",
            },
            name,
          ),
          box({ width: 120, height: 4, background: palette.primary }),
          box({ ...small, fontSize: 18 }, "completed the course"),
          box(
            {
              fontSize: titleSize,
              lineHeight: 1.2,
              textAlign: "center",
              justifyContent: "center",
              maxWidth: 880,
              wordBreak: "break-word",
            },
            title,
          ),
          length ? box(small, length) : box({}),
        ]),
        box(
          {
            justifyContent: "space-between",
            alignItems: "flex-end",
            borderTop: `1px solid #d8d6d0`,
            paddingTop: 18,
            gap: 24,
          },
          [
            box({ flexDirection: "column", gap: 4 }, [
              box(label, "Completed"),
              box({ fontSize: 17 }, certificateDate(certificate.completedAt)),
            ]),
            teachers
              ? box({ flexDirection: "column", gap: 4, alignItems: "center" }, [
                  box(label, "Teacher"),
                  box({ fontSize: 17 }, clip(teachers, 60)),
                ])
              : box({}),
            box({ flexDirection: "column", gap: 4, alignItems: "flex-end" }, [
              box(label, "Check it at"),
              box(
                { fontSize: 14, color: muted },
                clip(shortLink(certificate), 80),
              ),
            ]),
          ],
        ),
      ],
    ),
  );
}

/** The certificate drawn as a PNG, `width` pixels wide. */
async function drawPng(certificate: PublicCertificate, width: number) {
  const [{ default: draw }, { Resvg }] = await Promise.all([
    import("satori"),
    import("@resvg/resvg-js"),
  ]);
  const svg = await draw(certificateTree(certificate) as never, {
    ...page,
    fonts: await loadFonts(),
  });
  return new Resvg(svg, { fitTo: { mode: "width", value: width } })
    .render()
    .asPng();
}

/** A PDF string: ASCII as it is (escaped), anything else as UTF-16. */
function pdfText(text: string) {
  if (/^[\x20-\x7e]*$/.test(text))
    return `(${text.replace(/[\\()]/g, (char) => `\\${char}`)})`;
  const units: string[] = ["FEFF"];
  for (let i = 0; i < text.length; i++)
    units.push(text.charCodeAt(i).toString(16).padStart(4, "0"));
  return `<${units.join("")}>`;
}

/**
 * A one-page PDF of a JPEG filling the page, with a link over the foot to
 * `url` and the document's title. Hand-written: the format needs only the
 * objects, their byte offsets and a trailer.
 */
export function imagePdf(input: {
  jpeg: Buffer;
  width: number;
  height: number;
  url: string;
  title: string;
  author: string;
}) {
  const { width: w, height: h } = pdfPage;
  const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
  const objects: (string | Buffer)[][] = [
    ["<< /Type /Catalog /Pages 2 0 R >>"],
    ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
    [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R /Annots [6 0 R] >>`,
    ],
    [
      `<< /Type /XObject /Subtype /Image /Width ${input.width} /Height ${input.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${input.jpeg.length} >>\nstream\n`,
      input.jpeg,
      "\nendstream",
    ],
    [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`],
    [
      // The foot of the page, where it says where to check it.
      `<< /Type /Annot /Subtype /Link /Rect [0 0 ${w} 90] /Border [0 0 0] /A << /S /URI /URI ${pdfText(input.url)} >> >>`,
    ],
    [
      `<< /Title ${pdfText(input.title)} /Author ${pdfText(input.author)} /Producer (Certificates) >>`,
    ],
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

async function drawPdf(certificate: PublicCertificate) {
  const { default: sharp } = await import("sharp");
  const width = page.width * 2;
  const png = await drawPng(certificate, width);
  const { data, info } = await sharp(png)
    .flatten({ background: paper })
    .jpeg({ quality: 88, chromaSubsampling: "4:4:4" })
    .toBuffer({ resolveWithObject: true });
  return imagePdf({
    jpeg: data,
    width: info.width,
    height: info.height,
    url: `${certificate.site.url}${certificatePath(certificate.id)}`,
    title: `${certificate.course.title}: certificate of completion`,
    author: certificate.site.name,
  });
}

const maxDrawn = 100;

/** One certificate's PDF or image: its ETag, and the file, drawn on asking. */
export type CertificateFile = {
  // From what it says, so it's known before anything's drawn.
  etag: string;
  // Drawn already (or being drawn), so asking for it costs nothing.
  cached: boolean;
  file: () => Promise<Buffer>;
};

/**
 * The PDF and the image of certificates, cached by what they say, so an
 * unchanged certificate is drawn once. The ETag comes first, so a browser
 * holding the file is answered without drawing it. The drawing libraries
 * load on the first one, so a missing native binary breaks these, never
 * the server.
 */
export function createCertificateFiles(
  draw: {
    pdf?: (certificate: PublicCertificate) => Promise<Buffer>;
    png?: (certificate: PublicCertificate) => Promise<Buffer>;
  } = {},
) {
  const cache = new Map<string, Promise<Buffer>>();
  const make = (
    kind: "pdf" | "png",
    certificate: PublicCertificate,
    run: () => Promise<Buffer>,
  ): CertificateFile => {
    const key = createHash("sha256")
      .update(kind)
      .update(JSON.stringify(certificate))
      .digest("base64url")
      .slice(0, 16);
    return {
      etag: `"${key}"`,
      cached: cache.has(key),
      file: () => {
        let file = cache.get(key);
        if (!file) {
          file = run();
          file.catch(() => cache.delete(key));
          if (cache.size >= maxDrawn)
            cache.delete(cache.keys().next().value as string);
          cache.set(key, file);
        }
        return file;
      },
    };
  };
  return {
    pdf: (certificate: PublicCertificate) =>
      make("pdf", certificate, () => (draw.pdf ?? drawPdf)(certificate)),
    // 1200 wide, for share cards and the page's preview.
    png: (certificate: PublicCertificate) =>
      make("png", certificate, () =>
        (draw.png ?? ((one) => drawPng(one, 1200)))(certificate),
      ),
  };
}
export type CertificateFiles = ReturnType<typeof createCertificateFiles>;
