/*
 * A certificate of completion's page (PRD 99, part B2): /certificates/<id>,
 * rendered on the server and kept out of search. The certificate itself,
 * drawn like its PDF, then what proves it: the site that issued it, the
 * dates, and its link, which is the proof. Download the PDF, copy the link,
 * or add it to a LinkedIn profile. It shows what the certificate says and
 * nothing else about the student.
 */
import "../site/kit/site.css";
import "./certificate.css";
import {
  certificateDate,
  certificatePdfPath,
  formatMinutes,
  lessonCount,
  type PublicCertificate,
} from "@repo/contracts";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { BadgeCheck, Check, Copy, Download, Link2Off } from "lucide-react";
import { useState } from "react";
import { certificateOptions } from "./queries";

/** The issuer's mark: the site's orange disc round a dark square. */
function Mark() {
  return (
    <span className="cert-mark" aria-hidden="true">
      <span />
    </span>
  );
}

function length(certificate: PublicCertificate) {
  return [
    certificate.lessons ? lessonCount(certificate.lessons) : "",
    formatMinutes(certificate.minutes),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** LinkedIn's "Add licence or certification" form, filled in. */
function linkedInHref(certificate: PublicCertificate, url: string) {
  const issued = new Date(certificate.issuedAt);
  const params = new URLSearchParams({
    startTask: "CERTIFICATION_NAME",
    name: certificate.course.title,
    organizationName: certificate.site.name,
    issueYear: String(issued.getUTCFullYear()),
    issueMonth: String(issued.getUTCMonth() + 1),
    certUrl: url,
    certId: certificate.id,
  });
  return `https://www.linkedin.com/profile/add?${params}`;
}

function Paper({ certificate }: { certificate: PublicCertificate }) {
  const teachers = certificate.teachers.join(", ");
  const details = length(certificate);
  return (
    <article className="cert-paper" aria-label="Certificate of completion">
      <div className="cert-frame">
        <header className="cert-top">
          <span className="cert-issuer">
            <Mark />
            {certificate.site.name}
          </span>
          <span className="cert-label">Certificate of completion</span>
        </header>
        <div className="cert-body">
          <p className="cert-lead">This certifies that</p>
          <h1 className="cert-name">{certificate.name}</h1>
          <span className="cert-rule" aria-hidden="true" />
          <p className="cert-lead">completed the course</p>
          <p className="cert-course">
            {certificate.course.path ? (
              <a href={certificate.course.path}>{certificate.course.title}</a>
            ) : (
              certificate.course.title
            )}
          </p>
          {details && <p className="cert-length">{details}</p>}
        </div>
        <footer className="cert-foot">
          <div>
            <span className="cert-label">Completed</span>
            <span>{certificateDate(certificate.completedAt)}</span>
          </div>
          {teachers && (
            <div className="cert-foot-mid">
              <span className="cert-label">
                {certificate.teachers.length > 1 ? "Teachers" : "Teacher"}
              </span>
              <span>{teachers}</span>
            </div>
          )}
          <div className="cert-foot-end">
            <span className="cert-label">Certificate</span>
            <span className="cert-id">{certificate.id}</span>
          </div>
        </footer>
      </div>
    </article>
  );
}

function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="site-btn"
      data-variant="outline-dark"
      onClick={() => {
        void navigator.clipboard?.writeText(url).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {copied ? "Link copied" : "Copy the link"}
    </button>
  );
}

export default function CertificatePage() {
  const params = useParams({ strict: false }) as { certificateId?: string };
  const { data: certificate } = useSuspenseQuery(
    certificateOptions(params.certificateId ?? ""),
  );
  const url = `${certificate.site.url}/certificates/${certificate.id}`;
  return (
    <div className="site @container/page cert-page">
      <header className="site-wrap cert-bar">
        <Link to="/" className="t-h6 cert-home">
          {certificate.site.name}
        </Link>
        <span className="cert-verified">
          <BadgeCheck aria-hidden="true" />
          Verified certificate
        </span>
      </header>
      <main id="main-content" className="site-wrap cert-main">
        <Paper certificate={certificate} />
        <div className="cert-actions">
          <a
            href={certificatePdfPath(certificate.id)}
            className="site-btn"
            download={`certificate-${certificate.id}.pdf`}
          >
            <Download aria-hidden="true" />
            Download the PDF
          </a>
          <CopyLink url={url} />
          <a
            href={linkedInHref(certificate, url)}
            className="cert-text-link"
            target="_blank"
            rel="noreferrer"
          >
            Add it to LinkedIn
          </a>
        </div>
        <section className="cert-proof" aria-labelledby="cert-proof-title">
          <h2 id="cert-proof-title" className="t-h6">
            <BadgeCheck aria-hidden="true" />
            How to check it
          </h2>
          <p className="t-body">
            {certificate.site.name} issued this certificate on{" "}
            {certificateDate(certificate.issuedAt)} to {certificate.name}, who
            finished every lesson of {certificate.course.title} on{" "}
            {certificateDate(certificate.completedAt)}.
          </p>
          <p className="t-body">
            This page is the proof: it's served by{" "}
            {certificate.site.url.replace(/^https?:\/\//, "")} at the
            certificate's own link, which can't be guessed. If the student is
            removed from the course, the link stops working.
          </p>
        </section>
      </main>
    </div>
  );
}

/** An unknown or withdrawn certificate's link. */
export function CertificateNotFound() {
  return (
    <div className="site @container/page cert-page">
      <main id="main-content" className="site-wrap cert-main cert-missing">
        <span className="cert-missing-mark" aria-hidden="true">
          <Link2Off size={18} />
        </span>
        <h1 className="t-h4">There's no certificate at this link</h1>
        <p className="t-body">
          Check the whole link was copied. A certificate stops working if the
          student is removed from the course.
        </p>
        <Link to="/" className="site-btn" data-variant="outline-dark">
          Go to the site
        </Link>
      </main>
    </div>
  );
}
