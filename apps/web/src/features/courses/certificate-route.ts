/*
 * A certificate's route (PRD 99, part B2): /certificates/<id>. The loader
 * fetches the certificate through the API so the server renders it whole
 * and a shared link previews with its own image; an unknown id is the
 * route's 404. Never indexed: a certificate is the student's, shared by
 * them, not a page of the site's.
 */
import {
  certificateImagePath,
  certificatePath,
  certificateSentence,
  headFor,
} from "@repo/contracts";
import { notFound } from "@tanstack/react-router";
import { ApiError } from "../../lib/auth-client";
import { routeHead } from "../../lib/head";
import { queryClient } from "../../lib/query-client";
import { siteOrigin } from "../../lib/ssr";
import { certificateOptions } from "./queries";

export async function loadCertificate(id: string) {
  try {
    return await queryClient.ensureQueryData(certificateOptions(id));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) throw notFound();
    throw error;
  }
}

export function certificateHead(
  certificate?: Awaited<ReturnType<typeof loadCertificate>>,
) {
  if (!certificate) return {};
  return routeHead(
    headFor({
      origin: siteOrigin(),
      path: certificatePath(certificate.id),
      title: `${certificate.name}: ${certificate.course.title}`,
      description: certificateSentence(certificate),
      image: certificateImagePath(certificate.id),
      siteName: certificate.site.name,
      noindex: true,
    }),
  );
}
