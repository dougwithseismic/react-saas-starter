/*
 * What visitors told the site about themselves (PRD 95, part B): the
 * answers to questions `formAudienceProperty` names ("Which best describes
 * you?" as `role`, "How did you hear about us?" as `heard_from`, and any
 * question an admin turns on), saved on the browser's audience record under
 * the question's key, the newest answer winning. The account and address are
 * kept when known, so Admin → Audience shows them beside the subscriber with
 * that address. Forms tell us through `onSubmitted`; nothing here is sent
 * on anywhere.
 */
import {
  type AudienceProperties,
  type FormDefinition,
  type FormValue,
  formAudienceProperty,
  formatFormValue,
  formFields,
  formKeepsAnswersOnly,
  isFilled,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  isNull,
  or,
  schema,
  sql,
} from "@repo/db";
import type { Privacy } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import { typedAnswer } from "../forms/privacy.js";
import type { FormSender, FormSubmitted } from "../forms/service.js";

const { audienceProperties } = schema;

const labelMax = 300;

/** A sent form's answers as audience properties, by the question's key. */
export function answeredProperties(
  form: { id: string; definition: FormDefinition },
  answers: Record<string, unknown>,
  at: Date,
): AudienceProperties {
  const properties: AudienceProperties = {};
  for (const field of formFields(form.definition)) {
    const key = formAudienceProperty(field);
    if (!key) continue;
    // Stored answers passed the form's checks.
    const value = answers[field.key] as FormValue | undefined;
    if (typeof value === "boolean" || !isFilled(value) || value === undefined)
      continue;
    const label = formatFormValue(field, value).slice(0, labelMax);
    if (!label) continue;
    properties[key] = {
      label,
      value,
      // As the form's inbox reads it for a read-only account.
      typed: typedAnswer(field, value),
      formId: form.id,
      at: at.toISOString(),
    };
  }
  return properties;
}

/** Several records' properties as one: each key's newest answer. */
export function mergedProperties(
  records: readonly AudienceProperties[],
): AudienceProperties {
  const merged: AudienceProperties = {};
  for (const record of records)
    for (const [key, property] of Object.entries(record)) {
      const kept = merged[key];
      if (!kept || kept.at <= property.at) merged[key] = property;
    }
  return merged;
}

/** Properties as a read-only account sees them: what visitors typed hidden. */
export function propertiesShown(
  properties: AudienceProperties,
  privacy: Privacy,
  ...ids: string[]
): AudienceProperties {
  if (privacy.shows(...ids)) return properties;
  return Object.fromEntries(
    Object.entries(properties).map(([key, property]) => [
      key,
      property.typed
        ? {
            ...property,
            label: privacy.text(property.label, ...ids),
            value: privacy.text(property.label, ...ids),
          }
        : property,
    ]),
  );
}

export function createAudienceProperties(
  db: Database,
  logger?: Pick<Logger, "warn">,
) {
  return {
    /**
     * Saves a sent form's answers on the visitor's record, or, from a form
     * with none to save but an address (the newsletter overlay), gives the
     * record it already has that address. Nothing without a visitor (a
     * browser the cookie banner hasn't cleared has none), and nothing from a
     * form that keeps only its answers.
     */
    async answered(
      { form, submission }: FormSubmitted,
      { visitorId }: FormSender,
    ) {
      if (!visitorId || formKeepsAnswersOnly(form.definition.settings)) return;
      const properties = answeredProperties(
        form,
        submission.answers,
        submission.createdAt,
      );
      const email =
        (submission.email ?? submission.context.userEmail)
          ?.trim()
          .toLowerCase() || null;
      if (!Object.keys(properties).length) {
        if (email)
          await db
            .update(audienceProperties)
            .set({ email, updatedAt: new Date() })
            .where(
              and(
                eq(audienceProperties.visitorId, visitorId),
                isNull(audienceProperties.email),
              ),
            );
        return;
      }
      await db.transaction(async (tx) => {
        await tx
          .insert(audienceProperties)
          .values({ visitorId })
          .onConflictDoNothing();
        const [row] = await tx
          .select()
          .from(audienceProperties)
          .where(eq(audienceProperties.visitorId, visitorId))
          .for("update");
        await tx
          .update(audienceProperties)
          .set({
            // An answer restored from spam later never beats a newer one.
            properties: mergedProperties([row?.properties ?? {}, properties]),
            userId: submission.context.userId ?? row?.userId ?? null,
            email: email ?? row?.email ?? null,
            updatedAt: new Date(),
          })
          .where(eq(audienceProperties.visitorId, visitorId));
      });
    },

    /**
     * An address given in this browser, for its record that has none yet:
     * the newsletter signup a visitor makes after answering. Only once the
     * address is a subscriber, so a bot's post (stored as nothing) links
     * nothing.
     */
    async linkEmail(visitorId: string | null, email: string) {
      if (!visitorId) return;
      const address = email.trim().toLowerCase();
      try {
        await db
          .update(audienceProperties)
          .set({ email: address, updatedAt: new Date() })
          .where(
            sql`${audienceProperties.visitorId} = ${visitorId}
              and ${audienceProperties.email} is null
              and exists (select 1 from ${schema.subscribers}
                where ${schema.subscribers.email} = ${address})`,
          );
      } catch (error) {
        // The signup stands without it.
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Linking a visitor's answers to their address failed",
        );
      }
    },

    /**
     * What these addresses told the site, merged per address: from records
     * with the address, or signed in to an account with it. Accounts'
     * addresses are stored lowercased.
     */
    async forEmails(
      emails: readonly string[],
    ): Promise<Map<string, AudienceProperties>> {
      const found = new Map<string, AudienceProperties>();
      if (!emails.length) return found;
      // One array parameter, however many addresses an export holds.
      const wanted = sql.param([
        ...new Set(emails.map((email) => email.toLowerCase())),
      ]);
      const [byAddress, byAccount] = await Promise.all([
        db
          .select({
            email: audienceProperties.email,
            properties: audienceProperties.properties,
          })
          .from(audienceProperties)
          .where(sql`${audienceProperties.email} = any(${wanted}::text[])`),
        db
          .select({
            email: schema.user.email,
            properties: audienceProperties.properties,
          })
          .from(audienceProperties)
          .innerJoin(schema.user, eq(schema.user.id, audienceProperties.userId))
          .where(sql`${schema.user.email} = any(${wanted}::text[])`),
      ]);
      for (const row of [...byAddress, ...byAccount])
        if (row.email)
          found.set(
            row.email,
            mergedProperties([found.get(row.email) ?? {}, row.properties]),
          );
      return found;
    },

    /**
     * Erases what an address told the site, with the subscriber: every
     * record `forEmails` would show beside it, and the products it asked
     * to hear are back in stock (PRD 95, part C).
     */
    async eraseEmail(email: string) {
      const address = email.trim().toLowerCase();
      await db
        .delete(schema.storeStockAlerts)
        .where(eq(schema.storeStockAlerts.email, address));
      await db
        .delete(audienceProperties)
        .where(
          or(
            eq(audienceProperties.email, address),
            inArray(
              audienceProperties.userId,
              db
                .select({ id: schema.user.id })
                .from(schema.user)
                .where(eq(schema.user.email, address)),
            ),
          ),
        );
    },
  };
}

export type AudiencePropertiesStore = ReturnType<
  typeof createAudienceProperties
>;
