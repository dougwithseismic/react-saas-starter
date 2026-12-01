/*
 * The Locked block in the page editor (PRD 94): its settings (who can see
 * what's inside, the paywall the others meet, or nothing), what the Insert
 * tab adds, and which blocks the Insert tab offers where: Locked on pages,
 * the paywall's own blocks only in a paywall. Editor-only, so the site
 * never downloads it; the block itself is site/paywall/locked.tsx.
 */
import { useNode } from "@craftjs/core";
import {
  type AccessRule,
  type AccessRuleKind,
  accessRuleKind,
  accessRuleKindLabels,
  accessRuleKinds,
  accessRuleOf,
  type BlockSpec,
  type Feature,
  featureIds,
  featureLabels,
  isPopupKind,
  type LockedOtherwise,
  lockedBlockName,
  type OverlayKind,
  type PaidPlanId,
  paidPlanIds,
  paywallBlockNames,
  plans,
  readAccessRule,
  ruleSentence,
} from "@repo/contracts";
import { PanelSection } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { EyeOff, Lock } from "lucide-react";
import { paywallsOptions } from "../paywalls/queries";
import { Locked, newLockedRule } from "../site/paywall/locked";
import { Note } from "./effects-panel";
import type { LayerNamer } from "./icons";
import { Choice, MultiPick, Pick } from "./overlay-fields";

/** The Locked block's settings in the right panel. */
function LockedSettings() {
  const {
    actions: { setProp },
    rule: stored,
    paywall,
    otherwise,
  } = useNode((node) => ({
    rule: node.data.props.rule as unknown,
    paywall: (node.data.props.paywall as string | null) ?? null,
    otherwise: (node.data.props.otherwise as LockedOtherwise) ?? "paywall",
  }));
  const rule = readAccessRule(stored) ?? newLockedRule;
  const kind = accessRuleKind(rule);
  const list = useQuery(paywallsOptions);
  const paywalls = list.data?.paywalls ?? [];
  const fallback = paywalls.find((item) => item.isDefault);
  const set = (change: Partial<Record<string, unknown>>) =>
    setProp((props: Record<string, unknown>) => Object.assign(props, change));
  const setRule = (next: AccessRule) => set({ rule: next });
  return (
    <PanelSection title="Locked">
      <div className="grid gap-0.5 pb-2">
        <Pick<AccessRuleKind>
          label="Who can see it"
          value={kind}
          options={accessRuleKinds.map((each) => [
            each,
            accessRuleKindLabels[each],
          ])}
          onChange={(next) => setRule(accessRuleOf(next, rule))}
        />
        {"plans" in rule && (
          <MultiPick<PaidPlanId>
            label="Plans"
            value={rule.plans}
            options={paidPlanIds.map((plan) => [plan, plans[plan].name])}
            onChange={(next) => next.length > 0 && setRule({ plans: next })}
          />
        )}
        {"feature" in rule && (
          <Pick<Feature>
            label="Feature"
            value={rule.feature}
            options={featureIds.map((feature) => [
              feature,
              featureLabels[feature],
            ])}
            onChange={(feature) => setRule({ feature })}
          />
        )}
        <Note>{ruleSentence(rule)}</Note>
        <Choice<LockedOtherwise>
          label="Others see"
          value={otherwise}
          options={[
            ["paywall", "A paywall"],
            ["hide", "Nothing"],
          ]}
          onChange={(next) => set({ otherwise: next })}
        />
        {otherwise === "paywall" && (
          <Pick<string>
            label="Paywall"
            value={paywall ?? "default"}
            options={[
              [
                "default",
                `The site's default${fallback ? ` (${fallback.title})` : ""}`,
              ],
              ...paywalls.map(
                (item) =>
                  [
                    item.id,
                    `${item.title}${item.status === "draft" ? " (not published)" : ""}`,
                  ] as const,
              ),
            ]}
            onChange={(next) =>
              set({ paywall: next === "default" ? null : next })
            }
          />
        )}
        <Note>
          What's inside never reaches visitors without access, search or
          assistants. Check both sides with Viewing as, under the canvas.
        </Note>
      </div>
    </PanelSection>
  );
}

// Its settings, attached here so the site never downloads them.
Locked.craft = {
  ...Locked.craft,
  related: { ...Locked.craft?.related, settings: LockedSettings },
};
// Its mark in Layers: who it opens for, and whether it hides otherwise.
Object.assign(Locked, {
  badges: (props) => {
    const hides = props.otherwise === "hide";
    return [
      {
        icon: hides ? EyeOff : Lock,
        label: `Locked. ${ruleSentence(readAccessRule(props.rule))}${hides ? " Hidden from everyone else." : ""}`,
        tone: "accent",
      },
    ];
  },
} satisfies LayerNamer);

/** A new Locked block: any account, with a heading and a line inside. */
export const lockedSpec = (): BlockSpec => ({
  block: lockedBlockName,
  props: { rule: newLockedRule, paywall: null, otherwise: "paywall" },
  children: [
    {
      block: "Text",
      props: { text: "For members", preset: "h3", tag: "h3" },
    },
    {
      block: "Text",
      props: {
        text: "Only visitors with access see what's in here.",
        preset: "body",
        tag: "p",
      },
    },
  ],
});

/** The paywall's own blocks, as Insert adds them. */
export const paywallBlockSpecs: Record<string, () => BlockSpec> = {
  PaywallWhy: () => ({ block: "PaywallWhy", props: { text: "" } }),
  PaywallPlans: () => ({
    block: "PaywallPlans",
    props: {
      label: "Choose {plan}",
      freeLabel: "Create a free account",
      features: true,
    },
  }),
  PaywallSignIn: () => ({
    block: "PaywallSignIn",
    props: { text: "Already a member?", label: "Sign in" },
  }),
};

const paywallOnly: ReadonlySet<string> = new Set(paywallBlockNames);
const notInPaywall: ReadonlySet<string> = new Set([lockedBlockName]);
const neither: ReadonlySet<string> = new Set([
  lockedBlockName,
  ...paywallBlockNames,
]);

/**
 * What the Insert tab leaves out: in a paywall, the Locked block; in a
 * page, the paywall's blocks; in any other overlay (or a form), all of them.
 */
export function lockBlocksHidden(
  kind: OverlayKind | null | undefined,
): ReadonlySet<string> {
  if (kind && !isPopupKind(kind)) return notInPaywall;
  if (kind) return neither;
  return paywallOnly;
}
export const lockBlockNamesHidden = neither;
