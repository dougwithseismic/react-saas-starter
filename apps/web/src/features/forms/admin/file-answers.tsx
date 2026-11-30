/*
 * A file field's answer in the inbox: each file a visitor sent, opened
 * through the admin-only download route. Pictures show a small preview.
 * Viewers see the names; only admins can open what visitors send.
 */
import { fileAnswers, isReadOnly } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText } from "lucide-react";
import { sessionOptions } from "../../auth/queries";

const picture = /\.(jpe?g|png|webp|gif)$/i;

export function FileAnswers({
  formId,
  value,
}: {
  formId: string;
  value: unknown;
}) {
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const files = fileAnswers(value);
  if (!files.length) return <span className="text-(--fr-text-muted)">—</span>;
  return (
    <span className="grid gap-1.5">
      {files.map((file) => {
        const href = `/api/admin/forms/${encodeURIComponent(formId)}/files/${file.id}`;
        if (readOnly)
          return (
            <span key={file.id} className="flex items-center gap-1.5">
              <FileText className="size-3.5 shrink-0 text-(--fr-text-muted)" />
              <span className="truncate">{file.name}</span>
            </span>
          );
        return (
          <span key={file.id} className="grid gap-1.5">
            {picture.test(file.name) && (
              <a href={`${href}?inline=1`} target="_blank" rel="noreferrer">
                <img
                  src={`${href}?inline=1`}
                  alt={file.name}
                  loading="lazy"
                  className="max-h-40 max-w-full rounded-sm border border-border object-contain"
                />
              </a>
            )}
            <a
              href={href}
              download={file.name}
              className="flex items-center gap-1.5 text-tint hover:underline"
            >
              <Download className="size-3.5 shrink-0" />
              <span className="truncate">{file.name}</span>
            </a>
          </span>
        );
      })}
      {readOnly && (
        <span className="text-(--fr-text-muted)">
          Only admins can open files visitors send.
        </span>
      )}
    </span>
  );
}
