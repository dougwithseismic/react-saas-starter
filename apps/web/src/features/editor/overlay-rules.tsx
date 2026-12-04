/*
 * Who sees an overlay, in the editor (PRD 88, part B). The rule builder:
 * conditions joined by all or any, in groups one level deep, each turned
 * round with "is not", each reading as a sentence. And "Would it show?",
 * which runs the same `overlayVerdict` the live site does on facts typed
 * here (or this browser's), with a reason for each part.
 */
import {
  type CountryCode,
  countryFlag,
  countryName,
  freeDeliveryFor,
  freshOverlayHistory,
  newOverlayCondition,
  type OverlayAudience,
  type OverlayCondition,
  type OverlayConditionOf,
  type OverlayConditionType,
  type OverlayDeed,
  type OverlayDevice,
  type OverlayFacts,
  type OverlayFormWhen,
  type OverlayGroup,
  type OverlayPageOp,
  type OverlayRuleItem,
  type OverlaySettings,
  type OverlaySource,
  type OverlayUtmKey,
  type OverlayWeekday,
  overlayClock,
  overlayConditionGroups,
  overlayConditionLabels,
  overlayConditionSentence,
  overlayConditionsOf,
  overlayFactsFor,
  overlayFormSentAge,
  overlayFormWindow,
  overlayPageOpLabels,
  overlayPageOps,
  overlayPathCovers,
  overlayReadsProduct,
  overlayRuleLimits,
  overlayServerConditions,
  overlayServerNeeds,
  overlayShareNumber,
  overlaySources,
  overlayTargetRule,
  overlayUpgradeSettings,
  overlayUtmKeys,
  overlayVerdict,
  overlayWeekdayLabels,
  overlayWeekdays,
  type PlanId,
  pagePath,
  planIds,
  plans,
  siteLanguage,
  variantKeys,
} from "@repo/contracts";
import {
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PropertyRow,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, RotateCcw, Scale, Server, TriangleAlert, X } from "lucide-react";
import { Fragment, useId, useMemo, useState } from "react";
import { CountryPicker } from "../../components/country-picker";
import { useConsent } from "../../lib/consent";
import {
  overlaysOptions,
  siteCountryOptions,
  siteLanguagesOptions,
} from "../admin/queries";
import { experimentsOptions } from "../experiments/queries";
import { formsOptions } from "../forms/api";
import {
  browserFacts,
  pageSoldOut,
  visitorOptions,
} from "../site/overlays/facts";
import { VerdictList } from "../site/overlays/verdict-list";
import { storeOverviewOptions } from "../store/queries";
import { Note } from "./effects-panel";
import {
  Chip,
  Choice,
  MultiPick,
  NumberField,
  PagePicker,
  Pick,
  TextField,
  Toggle,
  targetLabel,
  useTargets,
} from "./overlay-fields";

type Issue = { path: PropertyKey[]; message: string };

const newId = () => Math.random().toString(36).slice(2, 10);

/* What the rule can name ------------------------------------------------ */

/** The forms, other overlays, tests and languages a rule can name. */
export function useRuleLists(overlayId: string) {
  const forms = useQuery(formsOptions);
  const overlays = useQuery(overlaysOptions);
  const tests = useQuery(experimentsOptions);
  const languages = useQuery(siteLanguagesOptions);
  return useMemo(() => {
    const formList = (forms.data?.forms ?? []).map(
      (form) => [form.id, form.name] as const,
    );
    const overlayList = (overlays.data?.overlays ?? [])
      .filter((overlay) => overlay.id !== overlayId)
      .map((overlay) => [overlay.id, overlay.title] as const);
    const testList = (tests.data?.experiments ?? []).map(
      (test) => [test.id, test.name, test.variantCount] as const,
    );
    const site = languages.data;
    const languageList = site
      ? [site.defaultLanguage, ...site.languages].map(
          (code) => [code, siteLanguage(code)?.name ?? code] as const,
        )
      : [];
    return {
      forms: formList,
      overlays: overlayList,
      tests: testList,
      languages: languageList,
      names: {
        forms: Object.fromEntries(formList),
        overlays: Object.fromEntries(
          (overlays.data?.overlays ?? []).map((overlay) => [
            overlay.id,
            overlay.title,
          ]),
        ),
        experiments: Object.fromEntries(
          testList.map(([id, name]) => [id, name]),
        ),
      },
    };
  }, [overlayId, forms.data, overlays.data, tests.data, languages.data]);
}
type Lists = ReturnType<typeof useRuleLists>;

/* Words ----------------------------------------------------------------- */

/** The two ways a condition reads: as it is, and turned round. */
function notWords(condition: OverlayCondition): [string, string] {
  switch (condition.type) {
    case "query":
      return condition.op === "present" ? ["Has", "Hasn't"] : ["Is", "Isn't"];
    case "visits":
    case "pages":
    case "time":
      return ["At least", "Fewer"];
    case "signedIn":
      return ["Signed in", "Signed out"];
    case "trial":
      return ["On a trial", "Not"];
    case "cart":
      return ["At least", "Fewer"];
    case "ordered":
      return ["Has", "Hasn't"];
    case "freeDelivery":
      return ["Reaches", "Doesn't"];
    case "consent":
      return ["Accepted", "Not yet"];
    case "form":
      return ["Sent", "Not sent"];
    case "overlay":
      return ["Has", "Hasn't"];
    case "variant":
      return ["In", "Not in"];
    case "dates":
    case "days":
    case "hours":
      return ["During", "Outside"];
    case "share":
      return ["Inside", "Outside"];
    default:
      return ["Is", "Isn't"];
  }
}

const deviceOptions = [
  ["desktop", "Computer"],
  ["tablet", "Tablet"],
  ["phone", "Phone"],
] as const satisfies readonly (readonly [OverlayDevice, string])[];
/** The checker's UTM fields, short enough for the panel. */
const utmLabels: Record<OverlayUtmKey, string> = {
  campaign: "Campaign",
  source: "UTM source",
  medium: "Medium",
};
const sourceOptions = overlaySources.map(
  (source) =>
    [
      source,
      source === "referral"
        ? "Other sites"
        : `${source[0]?.toUpperCase()}${source.slice(1)}`,
    ] as const,
);
const planOptions = planIds.map((id) => [id, plans[id].name] as const);
const dayOptions = overlayWeekdays.map(
  (day) =>
    [
      day,
      overlayWeekdayLabels[day].slice(0, 3),
      overlayWeekdayLabels[day],
    ] as const,
);
const deedOptions = [
  ["seen", "Seen it"],
  ["closed", "Closed it"],
  ["acted", "Acted on it"],
] as const satisfies readonly (readonly [OverlayDeed, string])[];
const formWhenOptions = [
  ["ever", "Ever"],
  ["within", "Last N days"],
  ["before", "Over N days ago"],
] as const satisfies readonly (readonly [OverlayFormWhen, string])[];
const dayMs = 86_400_000;
const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
const fromHours = Array.from(
  { length: 24 },
  (_, hour) => [String(hour), clock(hour)] as const,
);
const toHours = Array.from(
  { length: 24 },
  (_, index) => [String(index + 1), clock(index + 1)] as const,
);

/** A page condition's values carried over to another way of reading them. */
function convertPageValues(
  values: string[],
  from: OverlayPageOp,
  to: OverlayPageOp,
) {
  if (from === to) return values;
  const kept = values.flatMap((value) => {
    if (to === "folder") {
      const folder = value.endsWith("/*") ? value.slice(0, -2) : value;
      return folder === "/" || !folder.startsWith("/") ? [] : [folder];
    }
    if (to === "is") {
      const target = from === "folder" ? `${value}/*` : value;
      return overlayTargetRule.test(target) ? [target] : [];
    }
    return [value.endsWith("/*") ? value.slice(0, -2) : value];
  });
  return [...new Set(kept)];
}

/* Conditions ------------------------------------------------------------ */

/** A typed value added on Enter: part of an address. */
function AddText({
  label,
  placeholder,
  onAdd,
}: {
  label: string;
  placeholder: string;
  onAdd: (value: string) => void;
}) {
  const [text, setText] = useState("");
  const add = () => {
    const next = text.trim();
    if (!next) return;
    onAdd(next);
    setText("");
  };
  return (
    <div className="flex gap-1.5">
      <Input
        aria-label={label}
        placeholder={placeholder}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          add();
        }}
      />
      <Button
        variant="secondary"
        size="sm"
        onClick={add}
        disabled={!text.trim()}
      >
        Add
      </Button>
    </div>
  );
}

function PageFields({
  condition,
  set,
}: {
  condition: OverlayConditionOf<"page">;
  set: (next: OverlayCondition) => void;
}) {
  const { slugs, options, folders, loaded } = useTargets();
  const { op, values } = condition;
  const setValues = (next: string[]) => set({ ...condition, values: next });
  const covers = (value: string) =>
    slugs.some((slug) =>
      op === "folder"
        ? overlayPathCovers(`${value}/*`, pagePath(slug))
        : overlayPathCovers(value, pagePath(slug)),
    );
  const full = values.length >= overlayRuleLimits.values;
  const choices = (op === "folder" ? folders : options).filter(
    (option) => !values.includes(option),
  );
  return (
    <>
      <Pick<OverlayPageOp>
        label="The page"
        value={op}
        options={overlayPageOps.map((each) => [
          each,
          overlayPageOpLabels[each],
        ])}
        onChange={(next) =>
          set({
            ...condition,
            op: next,
            values: convertPageValues(values, op, next),
          })
        }
      />
      <div className="grid gap-1.5 px-2.5 pb-1.25">
        {values.length > 0 && (
          <ul className="grid gap-1" aria-label="Pages">
            {values.map((value) => (
              <Chip
                key={value}
                removeLabel={`Remove ${value}`}
                warning={
                  loaded && (op === "is" || op === "folder") && !covers(value)
                    ? "No page here now"
                    : undefined
                }
                onRemove={() =>
                  setValues(values.filter((item) => item !== value))
                }
              >
                {op === "is" ? targetLabel(value) : value}
              </Chip>
            ))}
          </ul>
        )}
        {op === "is" || op === "folder" ? (
          <PagePicker
            options={choices}
            label={op === "folder" ? (option) => option : targetLabel}
            onPick={(option) => setValues([...values, option])}
            trigger={
              <Button
                variant="secondary"
                size="sm"
                className="justify-start"
                disabled={full}
              >
                <Plus />
                {op === "folder" ? "Add a folder" : "Add a page or folder"}
              </Button>
            }
          />
        ) : (
          !full && (
            <AddText
              label={
                op === "starts" ? "Start of the address" : "Part of the address"
              }
              placeholder={op === "starts" ? "/blog" : "pricing"}
              onAdd={(value) =>
                !values.includes(value) && setValues([...values, value])
              }
            />
          )
        )}
      </div>
    </>
  );
}

function CountryFields({
  condition,
  set,
}: {
  condition: OverlayConditionOf<"country">;
  set: (next: OverlayCondition) => void;
}) {
  const id = useId();
  const header = useQuery(siteCountryOptions);
  const values = condition.values as CountryCode[];
  return (
    <div className="grid gap-1.5 px-2.5 pb-1.25">
      {header.data && !header.data.header && (
        <p
          role="note"
          className="flex gap-1.5 rounded-md bg-warning/10 px-2 py-1.5 text-[11px] text-warning leading-snug"
        >
          <TriangleAlert aria-hidden className="mt-px size-3 shrink-0" />
          <span>
            This site reads no country header, so no visitor's country is known
            and this never matches, turned round or not. Set one in{" "}
            <Link to="/admin/site/countries" className="underline">
              Site settings → Countries
            </Link>
            .
          </span>
        </p>
      )}
      {values.length > 0 && (
        <ul className="grid gap-1" aria-label="Countries">
          {values.map((code) => (
            <Chip
              key={code}
              removeLabel={`Remove ${countryName(code)}`}
              onRemove={() =>
                set({
                  ...condition,
                  values: values.filter((item) => item !== code),
                })
              }
            >
              <span aria-hidden>{countryFlag(code)} </span>
              {countryName(code)}
            </Chip>
          ))}
        </ul>
      )}
      {values.length < overlayRuleLimits.values && (
        <>
          <label htmlFor={id} className="sr-only">
            Add a country
          </label>
          <CountryPicker
            id={id}
            value=""
            onChange={(code) =>
              !values.includes(code) &&
              set({ ...condition, values: [...values, code] })
            }
          />
        </>
      )}
    </div>
  );
}

function LanguageFields({
  condition,
  set,
  lists,
}: {
  condition: OverlayConditionOf<"language">;
  set: (next: OverlayCondition) => void;
  lists: Lists;
}) {
  const left = lists.languages.filter(
    ([code]) => !condition.values.includes(code),
  );
  return (
    <div className="grid gap-1.5 px-2.5 pb-1.25">
      {condition.values.length > 0 && (
        <ul className="grid gap-1" aria-label="Languages">
          {condition.values.map((code) => (
            <Chip
              key={code}
              removeLabel={`Remove ${siteLanguage(code)?.name ?? code}`}
              onRemove={() =>
                set({
                  ...condition,
                  values: condition.values.filter((item) => item !== code),
                })
              }
            >
              {siteLanguage(code)?.name ?? code}
            </Chip>
          ))}
        </ul>
      )}
      {left.length > 0 && (
        <Pick
          label="Add a language"
          value=""
          placeholder="Choose"
          options={left}
          onChange={(code) =>
            set({ ...condition, values: [...condition.values, code] })
          }
        />
      )}
      {lists.languages.length <= 1 && (
        <Note>
          The site has one language. Add more in Site settings → Languages.
        </Note>
      )}
    </div>
  );
}

/** The rows that set a condition, by its type. */
function ConditionFields({
  condition,
  set,
  lists,
  timeZone,
}: {
  condition: OverlayCondition;
  set: (next: OverlayCondition) => void;
  lists: Lists;
  timeZone: string;
}) {
  switch (condition.type) {
    case "page":
      return <PageFields condition={condition} set={set} />;
    case "language":
      return <LanguageFields condition={condition} set={set} lists={lists} />;
    case "device":
      return (
        <MultiPick<OverlayDevice>
          label="Devices"
          value={condition.values}
          options={deviceOptions}
          onChange={(values) => set({ ...condition, values })}
        />
      );
    case "country":
      return <CountryFields condition={condition} set={set} />;
    case "source":
      return (
        <>
          <MultiPick<OverlaySource>
            label="Sources"
            value={condition.values}
            options={sourceOptions}
            onChange={(values) => set({ ...condition, values })}
          />
          <Note>
            Read from where the visit began: its referrer and UTM tags. Email
            covers newsletters and webmail.
          </Note>
        </>
      );
    case "referrer":
      return (
        <>
          <TextField
            label="Site"
            value={condition.value}
            placeholder="google"
            onCommit={(value) => set({ ...condition, value })}
          />
          <Note>
            Matches when the address of the site they came from contains this:
            “google” matches google.com and google.co.uk.
          </Note>
        </>
      );
    case "utm":
      return (
        <>
          <Pick
            label="Tag"
            value={condition.key}
            options={overlayUtmKeys.map((key) => [key, `utm_${key}`] as const)}
            onChange={(key) => set({ ...condition, key })}
          />
          <Choice
            label="Match"
            value={condition.op}
            options={[
              ["is", "Is"],
              ["contains", "Contains"],
            ]}
            onChange={(op) => set({ ...condition, op })}
          />
          <TextField
            label="Value"
            value={condition.value}
            placeholder="spring-sale"
            onCommit={(value) => set({ ...condition, value })}
          />
        </>
      );
    case "query":
      return (
        <>
          <TextField
            label="Parameter"
            prefix="?"
            value={condition.key}
            placeholder="ref"
            onCommit={(key) => set({ ...condition, key })}
          />
          <Choice
            label="Match"
            value={condition.op}
            options={[
              ["present", "Is there"],
              ["is", "Equals"],
            ]}
            onChange={(op) => set({ ...condition, op })}
          />
          {condition.op === "is" && (
            <TextField
              label="Value"
              value={condition.value}
              placeholder="partner"
              onCommit={(value) => set({ ...condition, value })}
            />
          )}
        </>
      );
    case "visitor":
      return (
        <Choice
          label="Visitor"
          value={condition.value}
          options={[
            ["new", "New"],
            ["returning", "Returning"],
          ]}
          onChange={(value) => set({ ...condition, value })}
        />
      );
    case "visits":
      return (
        <NumberField
          label="Visit"
          unit=""
          value={condition.min}
          onCommit={(min) => set({ ...condition, min })}
        />
      );
    case "pages":
      return (
        <NumberField
          label="Pages"
          unit="this visit"
          value={condition.min}
          onCommit={(min) => set({ ...condition, min })}
        />
      );
    case "time":
      return (
        <NumberField
          label="On the site"
          unit="sec"
          value={condition.min}
          onCommit={(min) => set({ ...condition, min })}
        />
      );
    case "plan":
      return (
        <MultiPick<PlanId>
          label="Plans"
          value={condition.values}
          options={planOptions}
          onChange={(values) => set({ ...condition, values })}
        />
      );
    case "form": {
      const window = overlayFormWindow(condition);
      return (
        <>
          <Pick
            label="Form"
            value={condition.formId}
            placeholder="Choose a form"
            options={lists.forms}
            onChange={(formId) => set({ ...condition, formId })}
          />
          <Pick<OverlayFormWhen>
            label="When"
            value={window.when}
            options={formWhenOptions}
            onChange={(when) => set({ ...condition, when, days: window.days })}
          />
          {window.when !== "ever" && (
            <NumberField
              label="Days"
              unit="days"
              value={window.days}
              onCommit={(days) => set({ ...condition, days })}
            />
          )}
          <Note>Counted in this browser, on any page.</Note>
        </>
      );
    }
    case "overlay":
      return (
        <>
          <Pick
            label="Overlay"
            value={condition.overlayId}
            placeholder="Choose one"
            options={lists.overlays}
            onChange={(overlayId) => set({ ...condition, overlayId })}
          />
          <Pick<OverlayDeed>
            label="What they did"
            value={condition.did}
            options={deedOptions}
            onChange={(did) => set({ ...condition, did })}
          />
        </>
      );
    case "variant": {
      const test = lists.tests.find(([id]) => id === condition.experimentId);
      const count = Math.max(2, test?.[2] ?? 2);
      return (
        <>
          <Pick
            label="Split test"
            value={condition.experimentId}
            placeholder="Choose a test"
            options={lists.tests.map(([id, name]) => [id, name] as const)}
            onChange={(experimentId) => set({ ...condition, experimentId })}
          />
          <Pick
            label="Variant"
            value={condition.key}
            options={[...variantKeys.slice(0, count)].map(
              (key) => [key, key.toUpperCase()] as const,
            )}
            onChange={(key) => set({ ...condition, key })}
          />
        </>
      );
    }
    case "dates":
      return (
        <>
          <DateField
            label="From"
            value={condition.from}
            onChange={(from) => set({ ...condition, from })}
          />
          <DateField
            label="Until"
            value={condition.to}
            onChange={(to) => set({ ...condition, to })}
          />
          <Note>Both days count, in the site's time zone ({timeZone}).</Note>
        </>
      );
    case "days":
      return (
        <>
          <MultiPick<OverlayWeekday>
            label="Days"
            value={condition.values}
            options={dayOptions}
            onChange={(values) => set({ ...condition, values })}
          />
          <Note>In the site's time zone ({timeZone}).</Note>
        </>
      );
    case "hours":
      return (
        <>
          <Pick
            label="From"
            value={String(condition.from)}
            options={fromHours}
            onChange={(from) => set({ ...condition, from: Number(from) })}
          />
          <Pick
            label="Until"
            value={String(condition.to)}
            options={toHours}
            onChange={(to) => set({ ...condition, to: Number(to) })}
          />
          <Note>
            In the site's time zone ({timeZone}); an end before the start runs
            past midnight.
          </Note>
        </>
      );
    case "share":
      return (
        <>
          <NumberField
            label="Share"
            unit="%"
            value={condition.percent}
            onCommit={(percent) => set({ ...condition, percent })}
          />
          <Note>
            Each browser draws a number once, so a visitor stays in or out on
            every visit.
          </Note>
        </>
      );
    case "signedIn":
      return <Note>Signed in to this site's app, as the server says.</Note>;
    case "trial":
      return <Note>Their organisation's plan is on a trial.</Note>;
    case "consent":
      return <Note>They accepted the cookie banner's analytics.</Note>;
    case "cart":
      return (
        <>
          <NumberField
            label="Items"
            unit="or more"
            value={condition.min}
            onCommit={(min) => set({ ...condition, min })}
          />
          <Note>As this browser last saw its cart.</Note>
        </>
      );
    case "ordered":
      return (
        <Note>
          A paid order from the store: checked out in this browser, or on their
          account when they're signed in.
        </Note>
      );
    case "soldOut":
      return (
        <Note>
          On a product's page, with nothing of it left to buy. Off a product
          page, it never matches.
        </Note>
      );
    case "freeDelivery":
      return (
        <Note>
          A rate in Store → Settings → Checkout ships free where they are, once
          the order is big enough. With no country known, only when every zone
          has one.
        </Note>
      );
  }
}

function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const id = useId();
  return (
    <PropertyRow label={label} htmlFor={id}>
      <Input
        id={id}
        type="date"
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value || null)}
      />
    </PropertyRow>
  );
}

/** The problems under a condition or group, as one line each. */
function problemsAt(issues: Issue[], at: PropertyKey[], nested = true) {
  const key = at.map(String).join(".");
  return [
    ...new Set(
      issues
        .filter((issue) => {
          const path = issue.path.map(String).join(".");
          if (path === key) return true;
          if (!path.startsWith(`${key}.`)) return false;
          // A group's own problems leave its members' to them.
          return nested || !/^conditions\.\d/.test(path.slice(key.length + 1));
        })
        .map((issue) => issue.message),
    ),
  ];
}

function Problems({ messages }: { messages: string[] }) {
  if (!messages.length) return null;
  return (
    <div className="grid gap-0.5 px-2.5 pb-1.5">
      {messages.map((message) => (
        <p key={message} role="alert" className="text-[11px] text-destructive">
          {message}
        </p>
      ))}
    </div>
  );
}

function RemoveButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-6 shrink-0 items-center justify-center rounded-sm text-(--fr-text-muted) outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
    >
      <X className="size-3" />
    </button>
  );
}

function ConditionCard({
  condition,
  onChange,
  onRemove,
  problems,
  lists,
  timeZone,
}: {
  condition: OverlayCondition;
  onChange: (next: OverlayCondition) => void;
  onRemove: () => void;
  problems: string[];
  lists: Lists;
  timeZone: string;
}) {
  const label = overlayConditionLabels[condition.type];
  const sentence = overlayConditionSentence(condition, lists.names);
  const [yes, no] = notWords(condition);
  const server = overlayServerConditions.includes(condition.type);
  return (
    <li
      data-condition={condition.type}
      aria-label={sentence}
      className="grid rounded-md border border-border bg-panel"
    >
      <div className="flex items-start gap-1.5 pt-1.5 pr-1 pl-2.5">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="flex items-center gap-1 text-(--fr-text-muted) text-[11px]">
            {label}
            {server && (
              <Server
                className="size-2.5"
                aria-label="Asked of the server when a page opens"
              />
            )}
          </span>
          <span className="text-foreground leading-snug">{sentence}</span>
        </div>
        <RemoveButton label={`Remove “${sentence}”`} onClick={onRemove} />
      </div>
      <Choice
        label="Reads"
        value={condition.not ? "not" : "is"}
        options={[
          ["is", yes],
          ["not", no],
        ]}
        onChange={(value) => onChange({ ...condition, not: value === "not" })}
      />
      <ConditionFields
        condition={condition}
        set={onChange}
        lists={lists}
        timeZone={timeZone}
      />
      <Problems messages={problems} />
    </li>
  );
}

/** The conditions to add, by kind, in a searchable popover. */
function AddCondition({
  label,
  disabled,
  variant = "secondary",
  only,
  onAdd,
}: {
  label: string;
  disabled?: boolean;
  variant?: "secondary" | "ghost";
  /** The only condition types it offers. */
  only?: readonly OverlayConditionType[];
  onAdd: (type: OverlayConditionType) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant={variant}
          size="sm"
          className="justify-start"
          disabled={disabled}
        >
          <Plus />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 overflow-hidden p-0">
        <Command>
          <CommandInput
            placeholder="Search conditions"
            aria-label="Search conditions"
            className="text-[13px]!"
          />
          <CommandList className="max-h-[min(340px,55vh)]">
            <CommandEmpty>No condition matches.</CommandEmpty>
            {overlayConditionGroups
              .filter((group) =>
                group.types.some((type) => !only || only.includes(type)),
              )
              .map((group) => (
                <CommandGroup key={group.label} heading={group.label}>
                  {group.types
                    .filter((type) => !only || only.includes(type))
                    .map((type) => (
                      <CommandItem
                        key={type}
                        value={`${overlayConditionLabels[type]} ${group.label}`}
                        onSelect={() => {
                          onAdd(type);
                          setOpen(false);
                        }}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {overlayConditionLabels[type]}
                        </span>
                        {overlayServerConditions.includes(type) && (
                          <Server aria-label="Asked of the server" />
                        )}
                      </CommandItem>
                    ))}
                </CommandGroup>
              ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** A new condition of a type, with an id for the list. */
const fresh = (type: OverlayConditionType) =>
  newOverlayCondition(type, newId());

/** "and" or "or" between two parts of a rule, as it reads. */
function Joiner({ match }: { match: "all" | "any" }) {
  return (
    <li
      aria-hidden
      className="px-2.5 text-[11px] text-(--fr-text-muted) uppercase tracking-wide"
    >
      {match === "all" ? "and" : "or"}
    </li>
  );
}

function GroupCard({
  group,
  index,
  onChange,
  onRemove,
  issues,
  lists,
  timeZone,
}: {
  group: OverlayGroup;
  index: number;
  onChange: (next: OverlayGroup) => void;
  onRemove: () => void;
  issues: Issue[];
  lists: Lists;
  timeZone: string;
}) {
  const at = ["audience", "conditions", index];
  const set = (conditions: OverlayCondition[]) =>
    onChange({ ...group, conditions });
  return (
    <li
      data-condition="group"
      className="grid gap-1.5 rounded-md border border-border border-dashed p-1.5"
    >
      <div className="flex items-center gap-1.5 pl-1">
        <span className="min-w-0 flex-1 font-medium text-[11px] text-(--fr-text-muted)">
          A group: {group.match === "all" ? "all" : "any"} of{" "}
          {group.conditions.length}
        </span>
        <RemoveButton label="Remove the group" onClick={onRemove} />
      </div>
      <Choice
        label="When"
        value={group.match}
        options={[
          ["all", "All match"],
          ["any", "Any match"],
        ]}
        onChange={(match) => onChange({ ...group, match })}
      />
      <Problems messages={problemsAt(issues, at, false)} />
      <ol className="grid gap-1" aria-label="Conditions in the group">
        {group.conditions.flatMap((condition, inner) => [
          ...(inner > 0
            ? [<Joiner key={`${condition.id}-join`} match={group.match} />]
            : []),
          <ConditionCard
            key={condition.id ?? inner}
            condition={condition}
            lists={lists}
            timeZone={timeZone}
            problems={problemsAt(issues, [...at, "conditions", inner])}
            onChange={(next) =>
              set(
                group.conditions.map((item, each) =>
                  each === inner ? next : item,
                ),
              )
            }
            onRemove={() =>
              group.conditions.length > 1
                ? set(group.conditions.filter((_, each) => each !== inner))
                : onRemove()
            }
          />,
        ])}
      </ol>
      <AddCondition
        label="Add to the group"
        variant="ghost"
        disabled={group.conditions.length >= overlayRuleLimits.groupConditions}
        onAdd={(type) => set([...group.conditions, fresh(type)])}
      />
    </li>
  );
}

/** Who sees it: the rule, built from conditions. */
export function RuleBuilder({
  audience,
  onChange,
  issues,
  lists,
  timeZone,
  pagesOnly = false,
}: {
  audience: OverlayAudience;
  onChange: (next: OverlayAudience) => void;
  issues: Issue[];
  lists: Lists;
  timeZone: string;
  /**
   * Offers only page conditions: for an in-place overlay (PRD 95), which
   * is part of its pages for everyone on them.
   */
  pagesOnly?: boolean;
}) {
  const { match, conditions } = audience;
  const set = (next: OverlayRuleItem[]) =>
    onChange({ ...audience, conditions: next });
  const count = overlayConditionsOf(audience).length;
  const full = count >= overlayRuleLimits.conditions;
  return (
    <div className="grid gap-1.5">
      {conditions.length === 0 ? (
        <Note>
          {pagesOnly
            ? "Every page. Add a page condition to choose which pages show it."
            : "Everyone, on every page its triggers run on. Add a condition to choose who sees it."}
        </Note>
      ) : (
        conditions.length > 1 && (
          <Choice
            label="Show when"
            value={match}
            options={[
              ["all", "All match"],
              ["any", "Any match"],
            ]}
            onChange={(next) => onChange({ ...audience, match: next })}
          />
        )
      )}
      <Problems
        messages={problemsAt(issues, ["audience"], false).filter(
          (message) => !conditions.length || message.startsWith("Use up to"),
        )}
      />
      {conditions.length > 0 && (
        <ol className="grid gap-1 px-2.5" aria-label="Who sees it">
          {conditions.flatMap((item, index) => [
            ...(index > 0
              ? [<Joiner key={`${item.id ?? index}-join`} match={match} />]
              : []),
            item.type === "group" ? (
              <GroupCard
                key={item.id ?? index}
                group={item}
                index={index}
                issues={issues}
                lists={lists}
                timeZone={timeZone}
                onChange={(next) =>
                  set(
                    conditions.map((each, at) => (at === index ? next : each)),
                  )
                }
                onRemove={() => set(conditions.filter((_, at) => at !== index))}
              />
            ) : (
              <ConditionCard
                key={item.id ?? index}
                condition={item}
                lists={lists}
                timeZone={timeZone}
                problems={problemsAt(issues, ["audience", "conditions", index])}
                onChange={(next) =>
                  set(
                    conditions.map((each, at) => (at === index ? next : each)),
                  )
                }
                onRemove={() => set(conditions.filter((_, at) => at !== index))}
              />
            ),
          ])}
        </ol>
      )}
      <div className="flex flex-wrap gap-1.5 px-2.5">
        <AddCondition
          label={pagesOnly ? "Add a page condition" : "Add a condition"}
          disabled={full}
          only={pagesOnly ? ["page"] : undefined}
          onAdd={(type) => set([...conditions, fresh(type)])}
        />
        {conditions.length > 0 && !pagesOnly && (
          <AddCondition
            label="Add a group"
            variant="ghost"
            disabled={full}
            onAdd={(type) =>
              set([
                ...conditions,
                {
                  id: newId(),
                  type: "group",
                  match: match === "all" ? "any" : "all",
                  conditions: [fresh(type)],
                },
              ])
            }
          />
        )}
      </div>
      {full && (
        <Note>
          A rule holds up to {overlayRuleLimits.conditions} conditions.
        </Note>
      )}
    </div>
  );
}

/* Would it show? -------------------------------------------------------- */

/** A wall-clock time ("2026-12-01T09:30") in a time zone, as a moment. */
export function zonedMoment(local: string, timeZone: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  // How far the zone's clock is from UTC near then, taken back off.
  const shown = overlayClock(guess, timeZone);
  const [y, m, d] = shown.date.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const offset = Date.UTC(y, m - 1, d, shown.hour, shown.minute) - guess;
  return guess - offset;
}

/** A moment as the zone's wall clock, for a datetime field. */
function wallClock(now: number, timeZone: string) {
  const shown = overlayClock(now, timeZone);
  return `${shown.date}T${String(shown.hour).padStart(2, "0")}:${String(shown.minute).padStart(2, "0")}`;
}

/** A browser number that lands inside (or outside) an overlay's share. */
function seedFor(overlayId: string, percent: number, inside: boolean) {
  for (let n = 0; n < 1000; n++) {
    const seed = `checker-${n}`;
    if (overlayShareNumber(seed, overlayId) < percent === inside) return seed;
  }
  return "checker";
}

const serverDefaults = {
  country: null,
  signedIn: false,
  plan: null,
  trial: false,
  ordered: false,
  freeDelivery: null,
  soldOut: null,
} satisfies Partial<OverlayFacts>;

/**
 * "Would it show?": the verdict for a visitor described here, or this
 * browser. Asks only for the facts the rule reads.
 */
export function RuleChecker({
  settings,
  overlayId,
  path,
  lists,
  timeZone,
}: {
  settings: OverlaySettings;
  overlayId: string;
  /** The page it previews on, to start from. */
  path: string;
  lists: Lists;
  timeZone: string;
}) {
  const queryClient = useQueryClient();
  const consent = useConsent();
  const { slugs } = useTargets();
  const [facts, setFacts] = useState<OverlayFacts>(() =>
    overlayFactsFor(path, Date.now(), serverDefaults),
  );
  const [when, setWhen] = useState("");
  const [share, setShare] = useState<"in" | "out">("in");
  const [filled, setFilled] = useState(false);
  const upgraded = overlayUpgradeSettings(settings);
  const conditions = overlayConditionsOf(upgraded.audience);
  const uses = new Set(conditions.map((condition) => condition.type));
  const sharePercent =
    conditions.find(
      (condition): condition is OverlayConditionOf<"share"> =>
        condition.type === "share",
    )?.percent ?? 50;
  const update = (more: Partial<OverlayFacts>) =>
    setFacts((current) => ({ ...current, ...more }));
  // Without a country header the live site never knows a country.
  const header = useQuery({
    ...siteCountryOptions,
    enabled: uses.has("country"),
  });
  const noHeader = uses.has("country") && !!header.data && !header.data.header;
  // The total that ships free to the visitor described, from the store.
  const store = useQuery({
    ...storeOverviewOptions,
    enabled: uses.has("freeDelivery"),
  });
  const freeOver = store.data
    ? freeDeliveryFor(store.data.settings.shippingZones, facts.country ?? null)
    : null;
  const shipsFree =
    store.data && freeOver !== null
      ? { amount: freeOver, currency: store.data.settings.currency }
      : null;
  const now = (when && zonedMoment(when, timeZone)) || Date.now();
  const verdict = overlayVerdict(
    settings,
    {
      ...facts,
      ...(header.data && {
        countryHeader: !!header.data.header,
        ...(noHeader && { country: null }),
      }),
      now,
      seed: uses.has("share")
        ? seedFor(overlayId, sharePercent, share === "in")
        : facts.seed,
    },
    {
      overlayId,
      site: { quiet: "off", minutes: 10, timeZone },
      names: lists.names,
      skipHistory: true,
    },
  );
  const fill = async () => {
    const visitor = overlayServerNeeds(settings).length
      ? await queryClient.fetchQuery(visitorOptions).catch(() => null)
      : null;
    const mine = browserFacts({
      overlay: { id: overlayId, settings },
      path: facts.path,
      language: facts.language,
      visitor,
      consent: consent.allowed,
      soldOut: overlayReadsProduct(settings)
        ? await pageSoldOut(queryClient, facts.path)
        : null,
    });
    setFacts({
      ...serverDefaults,
      ...mine,
      query: {},
      history: freshOverlayHistory,
    });
    setWhen("");
    setFilled(true);
  };
  const reset = () => {
    setFacts(overlayFactsFor(facts.path, Date.now(), serverDefaults));
    setWhen("");
    setFilled(false);
  };
  const pages = slugs.map(pagePath).sort((a, b) => a.localeCompare(b));
  const named = <T extends OverlayConditionType>(type: T) =>
    conditions.filter(
      (condition): condition is OverlayConditionOf<T> =>
        condition.type === type,
    );
  const forms = [
    ...new Set(
      named("form")
        .map((c) => c.formId)
        .filter(Boolean),
    ),
  ];
  // Forms a rule counts by when they were sent, to say how long ago.
  const dated = new Set(
    named("form")
      .filter((c) => overlayFormWindow(c).when !== "ever")
      .map((c) => c.formId),
  );
  const overlays = [
    ...new Set(
      named("overlay")
        .map((c) => c.overlayId)
        .filter(Boolean),
    ),
  ];
  const tests = [
    ...new Set(
      named("variant")
        .map((c) => c.experimentId)
        .filter(Boolean),
    ),
  ];
  const utmKeys = [...new Set(named("utm").map((c) => c.key))];
  const whenId = useId();
  return (
    <section
      aria-label="Would it show?"
      className="mx-2.5 mt-2 grid gap-0.5 rounded-md bg-input/60 pb-2.5"
    >
      <div className="flex items-center gap-1.5 px-2.5 pt-2.5">
        <Scale aria-hidden className="size-3.5 text-(--fr-text-muted)" />
        <h4 className="min-w-0 flex-1 font-[550] text-foreground">
          Would it show?
        </h4>
        <Button
          variant="ghost"
          size="sm"
          onClick={reset}
          aria-label="Start again from a first visit"
        >
          <RotateCcw />
        </Button>
      </div>
      <p className="px-2.5 pb-1 text-(--fr-text-muted) text-[11px] leading-snug">
        Describe a visitor, or{" "}
        <button
          type="button"
          onClick={fill}
          className="text-tint underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          fill in this browser
        </button>
        {filled ? " (filled in)" : ""}. The facts its rule reads:
      </p>
      <Pick
        label="Page"
        value={facts.path}
        options={(pages.includes(facts.path)
          ? pages
          : [facts.path, ...pages]
        ).map((page) => [page, page] as const)}
        onChange={(next) => update({ path: next })}
      />
      <Pick<OverlayDevice>
        label="Device"
        value={facts.device}
        options={deviceOptions}
        onChange={(device) => update({ device })}
      />
      {uses.has("language") && (
        <Pick
          label="Language"
          value={facts.language ?? ""}
          placeholder="The site's"
          options={lists.languages}
          onChange={(language) => update({ language })}
        />
      )}
      {noHeader && (
        <p
          role="note"
          className="mx-2.5 my-1 flex gap-1.5 rounded-md bg-warning/10 px-2 py-1.5 text-[11px] text-warning leading-snug"
        >
          <TriangleAlert aria-hidden className="mt-px size-3 shrink-0" />
          <span>
            This site reads no country header, so on the live site no visitor's
            country is known and a country condition never matches, turned round
            or not. Set one in{" "}
            <Link to="/admin/site/countries" className="underline">
              Site settings → Countries
            </Link>
            .
          </span>
        </p>
      )}
      {uses.has("country") && !noHeader && (
        <PropertyRow label="Country">
          <CountryPicker
            value={(facts.country ?? "") as CountryCode | ""}
            onChange={(country) => update({ country })}
          />
          {facts.country && (
            <button
              type="button"
              aria-label="Country not known"
              onClick={() => update({ country: null })}
              className="-ml-1.5 shrink-0 text-(--fr-text-muted) hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          )}
        </PropertyRow>
      )}
      {uses.has("source") && (
        <Pick<OverlaySource>
          label="Came from"
          value={facts.source ?? "direct"}
          options={sourceOptions}
          onChange={(source) => update({ source })}
        />
      )}
      {uses.has("referrer") && (
        <TextField
          label="Referrer"
          value={facts.referrer ?? ""}
          placeholder="None"
          onCommit={(referrer) => update({ referrer: referrer || null })}
        />
      )}
      {utmKeys.map((key) => (
        <TextField
          key={key}
          label={utmLabels[key]}
          value={facts.utm[key] ?? ""}
          placeholder="None"
          onCommit={(value) =>
            update({ utm: { ...facts.utm, [key]: value || undefined } })
          }
        />
      ))}
      {uses.has("query") && (
        <TextField
          label="Query string"
          prefix="?"
          value={new URLSearchParams(facts.query).toString()}
          placeholder="ref=partner"
          onCommit={(text) =>
            update({
              query: Object.fromEntries(
                new URLSearchParams(text.replace(/^\?/, "")),
              ),
            })
          }
        />
      )}
      {(uses.has("visitor") || uses.has("visits")) && (
        <NumberField
          label="Visit"
          unit=""
          value={facts.visit}
          onCommit={(visit) => update({ visit: Math.max(1, visit) })}
        />
      )}
      {uses.has("pages") && (
        <NumberField
          label="Pages"
          unit="this visit"
          value={facts.pagesThisVisit}
          onCommit={(pagesThisVisit) =>
            update({ pagesThisVisit: Math.max(1, pagesThisVisit) })
          }
        />
      )}
      {uses.has("time") && (
        <NumberField
          label="On the site"
          unit="sec"
          value={facts.secondsOnSite}
          onCommit={(secondsOnSite) =>
            update({ secondsOnSite: Math.max(0, secondsOnSite) })
          }
        />
      )}
      {(uses.has("signedIn") || uses.has("plan") || uses.has("trial")) && (
        <Toggle
          label="Signed in"
          checked={facts.signedIn ?? false}
          onChange={(signedIn) =>
            update({
              signedIn,
              ...(signedIn ? {} : { plan: null, trial: false }),
            })
          }
        />
      )}
      {uses.has("plan") && facts.signedIn && (
        <Pick<PlanId>
          label="Plan"
          value={facts.plan ?? ""}
          placeholder="None"
          options={planOptions}
          onChange={(plan) => update({ plan })}
        />
      )}
      {uses.has("trial") && facts.signedIn && (
        <Toggle
          label="On a trial"
          checked={facts.trial ?? false}
          onChange={(trial) => update({ trial })}
        />
      )}
      {uses.has("cart") && (
        <NumberField
          label="In the cart"
          unit="items"
          value={facts.cartCount ?? 0}
          onCommit={(cartCount) =>
            update({ cartCount: Math.max(0, cartCount) })
          }
        />
      )}
      {uses.has("ordered") && (
        <Toggle
          label="Has ordered"
          checked={facts.ordered ?? false}
          onChange={(ordered) => update({ ordered })}
        />
      )}
      {uses.has("soldOut") && (
        <Toggle
          label="On a sold-out product"
          checked={facts.soldOut === true}
          onChange={(on) => update({ soldOut: on ? true : null })}
        />
      )}
      {uses.has("freeDelivery") && shipsFree && (
        <Toggle
          label="Free delivery reaches them"
          checked={!!facts.freeDelivery}
          onChange={(on) => update({ freeDelivery: on ? shipsFree : null })}
        />
      )}
      {uses.has("freeDelivery") && store.data && !shipsFree && (
        <Note>
          No delivery rate ships free
          {facts.country ? " there" : " everywhere"} yet: set a free-over amount
          in Store → Settings → Checkout.
        </Note>
      )}
      {forms.map((formId) => {
        const name = lists.names.forms[formId] ?? "the form";
        const sent = facts.formsSent.includes(formId);
        const age = overlayFormSentAge(facts, formId);
        return (
          <Fragment key={formId}>
            <Toggle
              label={`Sent “${name}”`}
              checked={sent}
              onChange={(on) =>
                update({
                  formsSent: on
                    ? [...facts.formsSent, formId]
                    : facts.formsSent.filter((id) => id !== formId),
                })
              }
            />
            {sent && dated.has(formId) && (
              <NumberField
                label={`Days since they sent “${name}”`}
                unit="days"
                value={Math.floor(age / dayMs)}
                onCommit={(days) =>
                  update({
                    formsSentAt: {
                      ...facts.formsSentAt,
                      [formId]: facts.now - Math.max(0, days) * dayMs,
                    },
                  })
                }
              />
            )}
          </Fragment>
        );
      })}
      {overlays.map((id) => (
        <div key={id} className="grid">
          <span className="truncate px-2.5 pt-1 text-label">
            “{lists.names.overlays[id] ?? "Another overlay"}”
          </span>
          <MultiPick<OverlayDeed>
            label={`What they did with “${lists.names.overlays[id] ?? "another overlay"}”`}
            value={
              Object.entries(facts.overlays[id] ?? {})
                .filter(([, on]) => on)
                .map(([deed]) => deed) as OverlayDeed[]
            }
            options={deedOptions}
            onChange={(deeds) =>
              update({
                overlays: {
                  ...facts.overlays,
                  [id]: Object.fromEntries(
                    deedOptions.map(([deed]) => [deed, deeds.includes(deed)]),
                  ),
                },
              })
            }
          />
        </div>
      ))}
      {tests.map((id) => {
        const test = lists.tests.find(([each]) => each === id);
        const count = Math.max(2, test?.[2] ?? 2);
        return (
          <Pick
            key={id}
            label={`In “${lists.names.experiments[id] ?? "the test"}”`}
            value={facts.variants[id] ?? "none"}
            options={[
              ["none", "Not in it"],
              ...[...variantKeys.slice(0, count)].map(
                (key) => [key, `Variant ${key.toUpperCase()}`] as const,
              ),
            ]}
            onChange={(key) => {
              const { [id]: _, ...rest } = facts.variants;
              update({
                variants: key === "none" ? rest : { ...rest, [id]: key },
              });
            }}
          />
        );
      })}
      {(uses.has("dates") || uses.has("days") || uses.has("hours")) && (
        <PropertyRow label={`When (${timeZone})`} htmlFor={whenId}>
          <Input
            id={whenId}
            type="datetime-local"
            value={when || wallClock(now, timeZone)}
            onChange={(event) => setWhen(event.target.value)}
          />
        </PropertyRow>
      )}
      {uses.has("share") && (
        <Choice
          label="Their number"
          value={share}
          options={[
            ["in", `In the ${sharePercent}%`],
            ["out", "Outside"],
          ]}
          onChange={setShare}
        />
      )}
      {uses.has("consent") && (
        <Toggle
          label="Accepted cookies"
          checked={facts.consent}
          onChange={(on) => update({ consent: on })}
        />
      )}
      <div className="px-2.5 pt-2">
        <VerdictList verdict={verdict} />
      </div>
      <Note>
        How often and quiet time depend on each visitor's history: Preview on
        page checks them for this browser.
      </Note>
    </section>
  );
}
