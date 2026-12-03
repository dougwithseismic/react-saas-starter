/*
 * Comments as a read-only account reads them (PRD 114): real members
 * appear by their initials with no photo or profile link, and what they
 * wrote reads "Hidden in the demo". The demo's own people and its sample
 * comments read whole.
 */
import type {
  AdminComment,
  AdminComments,
  Comment,
  Comments,
} from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";

export function commentsView(privacy: Privacy) {
  const comment = <C extends Comment>(row: C): C => {
    if (!privacy.masks || privacy.shows(row.id, row.author.id)) return row;
    return {
      ...row,
      author: {
        ...row.author,
        name: privacy.name(row.author.name),
        image: null,
        path: null,
      },
      body: row.body && privacy.text(row.body),
    };
  };
  const admin = (row: AdminComment): AdminComment => {
    if (!privacy.masks || privacy.shows(row.id, row.author.id)) return row;
    return {
      ...row,
      author: { ...row.author, ...privacy.person(row.author) },
      body: privacy.text(row.body),
      reports: row.reports && {
        ...row.reports,
        notes: row.reports.notes.map((note) => privacy.text(note)),
      },
    };
  };
  return {
    list: (list: Comments): Comments => ({
      ...list,
      comments: list.comments.map((row) => ({
        ...comment(row),
        replies: row.replies.map(comment),
      })),
    }),
    admin,
    adminList: (list: AdminComments): AdminComments => ({
      ...list,
      items: list.items.map(admin),
    }),
  };
}
