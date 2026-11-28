import { randomBytes, randomUUID } from "node:crypto";
import {
  type AffiliateInvite,
  type InviteStatus,
  inviteDays,
} from "@repo/contracts";
import { and, type Database, desc, eq, gt, isNull, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Groups } from "./groups.js";

type InviteRow = typeof schema.affiliateInvites.$inferSelect;
const day = 86_400_000;

export function inviteStatus(row: InviteRow, now: Date): InviteStatus {
  if (row.acceptedAt) return "accepted";
  if (row.revokedAt) return "revoked";
  if (row.expiresAt.getTime() <= now.getTime()) return "expired";
  return "pending";
}

// Invitations to join a group, one per email address. The token in the link
// only works for someone signed in with that address, so a forwarded link
// doesn't let anyone else in.
export function createInvites(
  db: Database,
  options: { appOrigin: string; groups: Groups; now: () => Date },
) {
  const { groups, now } = options;
  const link = (token: string) =>
    `${options.appOrigin}/affiliates?invite=${encodeURIComponent(token)}`;

  async function rows(where?: ReturnType<typeof eq>) {
    return db
      .select({
        invite: schema.affiliateInvites,
        group: schema.affiliateGroups,
        inviterName: schema.user.name,
      })
      .from(schema.affiliateInvites)
      .innerJoin(
        schema.affiliateGroups,
        eq(schema.affiliateGroups.id, schema.affiliateInvites.groupId),
      )
      .leftJoin(
        schema.user,
        eq(schema.user.id, schema.affiliateInvites.invitedBy),
      )
      .where(where)
      .orderBy(desc(schema.affiliateInvites.createdAt))
      .limit(200);
  }
  function dto(row: Awaited<ReturnType<typeof rows>>[number]): AffiliateInvite {
    const { invite } = row;
    return {
      id: invite.id,
      email: invite.email,
      group: groups.ref(row.group),
      link: link(invite.token),
      status: inviteStatus(invite, now()),
      createdAt: invite.createdAt.toISOString(),
      expiresAt: invite.expiresAt.toISOString(),
      acceptedAt: invite.acceptedAt?.toISOString() ?? null,
      invitedBy: invite.invitedBy
        ? { id: invite.invitedBy, name: row.inviterName ?? "" }
        : null,
    };
  }

  return {
    link,
    async list() {
      return (await rows()).map(dto);
    },
    // Invites an address to a group. An earlier unused invite for the same
    // address is revoked, so only the newest link works.
    async create(email: string, groupId: string, adminId: string) {
      const address = email.trim().toLowerCase();
      const [already] = await db
        .select({ status: schema.affiliates.status })
        .from(schema.affiliates)
        .innerJoin(schema.user, eq(schema.user.id, schema.affiliates.userId))
        .where(eq(schema.user.email, address))
        .limit(1);
      if (already && ["approved", "suspended"].includes(already.status))
        throw new HTTPException(409, {
          message:
            "That person is already an affiliate. Move their group instead.",
        });
      const at = now();
      const id = randomUUID();
      await db.transaction(async (tx) => {
        await tx
          .update(schema.affiliateInvites)
          .set({ revokedAt: at })
          .where(
            and(
              eq(schema.affiliateInvites.email, address),
              isNull(schema.affiliateInvites.acceptedAt),
              isNull(schema.affiliateInvites.revokedAt),
            ),
          );
        await tx.insert(schema.affiliateInvites).values({
          id,
          token: randomBytes(24).toString("base64url"),
          email: address,
          groupId,
          invitedBy: adminId,
          createdAt: at,
          expiresAt: new Date(at.getTime() + inviteDays * day),
        });
      });
      const [row] = await rows(eq(schema.affiliateInvites.id, id));
      if (!row) throw new Error("The invite is missing");
      return dto(row);
    },
    async revoke(id: string) {
      const [row] = await db
        .update(schema.affiliateInvites)
        .set({ revokedAt: now() })
        .where(
          and(
            eq(schema.affiliateInvites.id, id),
            isNull(schema.affiliateInvites.acceptedAt),
            isNull(schema.affiliateInvites.revokedAt),
          ),
        )
        .returning({ id: schema.affiliateInvites.id });
      if (!row) {
        const [exists] = await rows(eq(schema.affiliateInvites.id, id));
        if (!exists)
          throw new HTTPException(404, {
            message: "That invite doesn't exist",
          });
        throw new HTTPException(409, {
          message: "That invite was already used or revoked",
        });
      }
      const [updated] = await rows(eq(schema.affiliateInvites.id, id));
      if (!updated) throw new Error("The invite is missing");
      return dto(updated);
    },
    // The invite behind a token, with its group, or null.
    async lookup(token: string) {
      const [row] = await db
        .select({
          invite: schema.affiliateInvites,
          group: schema.affiliateGroups,
        })
        .from(schema.affiliateInvites)
        .innerJoin(
          schema.affiliateGroups,
          eq(schema.affiliateGroups.id, schema.affiliateInvites.groupId),
        )
        .where(eq(schema.affiliateInvites.token, token))
        .limit(1);
      return row ? { ...row, status: inviteStatus(row.invite, now()) } : null;
    },
    // Marks an invite used, if it still can be. Returns false when someone
    // used, revoked or outlived it first.
    async accept(
      writer: Pick<Database, "update">,
      inviteId: string,
      affiliateId: string,
    ) {
      const [row] = await writer
        .update(schema.affiliateInvites)
        .set({ acceptedAt: now(), affiliateId })
        .where(
          and(
            eq(schema.affiliateInvites.id, inviteId),
            isNull(schema.affiliateInvites.acceptedAt),
            isNull(schema.affiliateInvites.revokedAt),
            gt(schema.affiliateInvites.expiresAt, now()),
          ),
        )
        .returning({ id: schema.affiliateInvites.id });
      return Boolean(row);
    },
  };
}
export type Invites = ReturnType<typeof createInvites>;
