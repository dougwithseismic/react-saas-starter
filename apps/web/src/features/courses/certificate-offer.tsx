/*
 * A finished learner's certificate (PRD 99, part B2), on the completion
 * screen and the course's offer: the name to put on it (their account's to
 * start with) and Get your certificate, then its page and PDF. Issued once;
 * asking again with another name changes it on the same link.
 */
import {
  type CourseProgress,
  certificatePdfPath,
  type PublicCourse,
} from "@repo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Award, Download } from "lucide-react";
import { useId, useState } from "react";
import { sessionOptions } from "../auth/queries";
import { courseProgressKey, issueCertificate } from "./queries";

/**
 * Whether a learner's progress has a certificate to show or to ask for:
 * theirs once issued, or the offer while every lesson published now has
 * been completed (the server's own rule, so a lesson added since keeps it
 * back and unticking one doesn't).
 */
export function certificateShown(
  course: Pick<PublicCourse, "certificates">,
  progress: CourseProgress | undefined,
) {
  if (!progress) return false;
  return (
    !!progress.certificate ||
    (!!course.certificates && !!progress.everyLessonDone)
  );
}

export function CertificateOffer({
  course,
  progress,
  align = "start",
}: {
  course: PublicCourse;
  progress: CourseProgress;
  align?: "start" | "center";
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const session = useQuery(sessionOptions);
  const [name, setName] = useState<string | null>(null);
  const issue = useMutation({
    mutationFn: (input: { name?: string }) =>
      issueCertificate(course.slug, input),
    onSuccess: (certificate) => {
      queryClient.setQueryData<CourseProgress>(
        courseProgressKey(course.slug),
        (before) => (before ? { ...before, certificate } : before),
      );
    },
  });
  if (!certificateShown(course, progress)) return null;
  const certificate = progress.certificate;
  if (certificate)
    return (
      <div className="co-cert" data-align={align}>
        <p className="co-cert-head">
          <Award aria-hidden="true" />
          Your certificate of completion, in the name of {certificate.name}
        </p>
        <div className="co-cert-actions">
          <Link
            to="/certificates/$certificateId"
            params={{ certificateId: certificate.id }}
            className="site-btn"
          >
            View your certificate
          </Link>
          <a
            href={certificatePdfPath(certificate.id)}
            className="co-cert-link"
            download={`certificate-${course.slug}.pdf`}
          >
            <Download aria-hidden="true" />
            Download the PDF
          </a>
        </div>
      </div>
    );
  const value = name ?? session.data?.user.name ?? "";
  return (
    <form
      className="co-cert"
      data-align={align}
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = value.trim();
        issue.mutate(trimmed ? { name: trimmed } : {});
      }}
    >
      <p className="co-cert-head">
        <Award aria-hidden="true" />
        You've earned a certificate of completion
      </p>
      <label htmlFor={id} className="co-cert-label">
        The name to put on it
      </label>
      <div className="co-cert-row">
        <input
          id={id}
          className="co-cert-input"
          value={value}
          maxLength={120}
          autoComplete="name"
          onChange={(event) => setName(event.target.value)}
        />
        <button
          type="submit"
          className="site-btn"
          disabled={issue.isPending || !value.trim()}
        >
          {issue.isPending ? "Getting it…" : "Get your certificate"}
        </button>
      </div>
      <p className="co-cert-note">
        Anyone you share its link with can check it's real. It shows this name,
        the course and the date you finished, nothing else about you.
      </p>
      {issue.error && (
        <p className="co-problem" role="alert">
          {issue.error.message}
        </p>
      )}
    </form>
  );
}
