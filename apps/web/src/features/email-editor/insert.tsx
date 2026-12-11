/*
 * The email's Insert tab (PRD 146): its blocks in groups, each added with a
 * click next to what's chosen, or dragged onto the canvas. Cards come from
 * the site's posts and products; an automation's email can put in the
 * reader's first name; the footer is there already, once.
 */
import { Element, ROOT_NODE, useEditor } from "@craftjs/core";
import {
  type EmailCard as EmailCardRef,
  emailFirstNameSlot,
} from "@repo/contracts";
import { PanelRow, PanelSection, Tooltip, toast } from "@repo/ui";
import {
  CalendarDays,
  Columns2,
  Columns3,
  Newspaper,
  Plus,
  UserRound,
} from "lucide-react";
import { type ReactElement, useCallback, useState } from "react";
import { useVariantChrome } from "../editor/editor";
import { revealLayer } from "../editor/layer-actions";
import { CardPicker } from "../email/card-picker";
import {
  EmailButton,
  EmailCard,
  EmailColumn,
  EmailColumns,
  EmailDivider,
  EmailHeading,
  EmailImage,
  EmailPaywallBreak,
  EmailSection,
  EmailSocial,
  EmailSpacer,
  EmailText,
  emailBlockIcon,
} from "./blocks";
import { type EmailVariable, wordVariables } from "./canvas";

type Insertable = {
  id: string;
  label: string;
  icon: typeof Plus;
  /** Where it goes: on the email itself, or inside a section or column. */
  place: "section" | "block" | "row";
  make: () => ReactElement;
};

const twoColumns = () => (
  <Element is={EmailColumns} canvas>
    <Element is={EmailColumn} canvas />
    <Element is={EmailColumn} canvas />
  </Element>
);
const threeColumns = () => (
  <Element is={EmailColumns} canvas>
    <Element is={EmailColumn} canvas />
    <Element is={EmailColumn} canvas />
    <Element is={EmailColumn} canvas />
  </Element>
);

const layout: Insertable[] = [
  {
    id: "section",
    label: "Section",
    icon: emailBlockIcon("EmailSection"),
    place: "section",
    make: () => (
      <Element is={EmailSection} canvas ground="card" padding="medium" />
    ),
  },
  {
    id: "columns-2",
    label: "Two columns",
    icon: Columns2,
    place: "row",
    make: twoColumns,
  },
  {
    id: "columns-3",
    label: "Three columns",
    icon: Columns3,
    place: "row",
    make: threeColumns,
  },
  {
    id: "divider",
    label: "Divider",
    icon: emailBlockIcon("EmailDivider"),
    place: "block",
    make: () => <Element is={EmailDivider} />,
  },
  {
    id: "spacer",
    label: "Spacer",
    icon: emailBlockIcon("EmailSpacer"),
    place: "block",
    make: () => <Element is={EmailSpacer} size="medium" />,
  },
];

const content: Insertable[] = [
  {
    id: "heading",
    label: "Heading",
    icon: emailBlockIcon("EmailHeading"),
    place: "block",
    make: () => (
      <Element
        is={EmailHeading}
        text="A clear headline"
        level="h2"
        align="left"
      />
    ),
  },
  {
    id: "text",
    label: "Text",
    icon: emailBlockIcon("EmailText"),
    place: "block",
    make: () => (
      <Element
        is={EmailText}
        text="Say what's new in a sentence or two."
        style="body"
        align="left"
      />
    ),
  },
  {
    id: "image",
    label: "Image",
    icon: emailBlockIcon("EmailImage"),
    place: "block",
    make: () => (
      <Element
        is={EmailImage}
        src=""
        alt=""
        href=""
        size="full"
        align="center"
      />
    ),
  },
  {
    id: "button",
    label: "Button",
    icon: emailBlockIcon("EmailButton"),
    place: "block",
    make: () => (
      <Element
        is={EmailButton}
        label="Read more"
        href=""
        align="left"
        width="auto"
      />
    ),
  },
  {
    id: "social",
    label: "Social links",
    icon: emailBlockIcon("EmailSocial"),
    place: "block",
    make: () => <Element is={EmailSocial} align="center" />,
  },
];

/** Adds blocks next to what's chosen, as the page editor's Insert does. */
export function useEmailInsert() {
  const { actions, query } = useEditor();
  // A phone's Insert is a sheet over the canvas: it goes, so the block shows.
  const chrome = useVariantChrome() as ReturnType<
    typeof useVariantChrome
  > | null;
  return useCallback(
    (
      item: Pick<Insertable, "place" | "make">,
      /** Props set on the block as it's made (a card's `ref`, which JSX keeps for itself). */
      patch?: Record<string, unknown>,
    ) => {
      const nodes = query.getNodes();
      const name = (id: string | null | undefined) =>
        (id && nodes[id]?.data.name) || "";
      const parentOf = (id: string) => nodes[id]?.data.parent ?? null;
      const sections = nodes[ROOT_NODE]?.data.nodes ?? [];
      /** The section holding a layer, if any. */
      const sectionOf = (id: string): string | null => {
        let at: string | null = id;
        while (at && at !== ROOT_NODE) {
          if (name(at) === "EmailSection") return at;
          at = parentOf(at);
        }
        return null;
      };
      const [selected] = query.getEvent("selected").all();
      let parent: string = ROOT_NODE;
      let index: number | undefined;
      let element = item.make();
      if (item.place === "section") {
        const section = selected ? sectionOf(selected) : null;
        if (section) index = sections.indexOf(section) + 1;
      } else {
        const chosen = selected && selected !== ROOT_NODE ? selected : null;
        const kind = name(chosen);
        if (chosen && kind === "EmailSection") parent = chosen;
        else if (chosen && kind === "EmailColumn" && item.place === "block")
          parent = chosen;
        else if (chosen && kind === "EmailColumn") {
          // A row goes after the row holding the column.
          const row = parentOf(chosen);
          const section = row ? parentOf(row) : null;
          if (row && section) {
            parent = section;
            index = (nodes[section]?.data.nodes ?? []).indexOf(row) + 1;
          }
        } else if (chosen && kind !== "EmailFooter") {
          const holder = parentOf(chosen);
          // A row can't go inside a column: it goes after the row.
          if (
            holder &&
            name(holder) === "EmailColumn" &&
            item.place === "row"
          ) {
            const row = parentOf(holder);
            const section = row ? parentOf(row) : null;
            if (row && section) {
              parent = section;
              index = (nodes[section]?.data.nodes ?? []).indexOf(row) + 1;
            }
          } else if (holder && holder !== ROOT_NODE) {
            parent = holder;
            index = (nodes[holder]?.data.nodes ?? []).indexOf(chosen) + 1;
          }
        }
        if (parent === ROOT_NODE) {
          // Loose blocks go into the last section; with none, a new one.
          const last = sections.at(-1);
          if (last) parent = last;
          else
            element = (
              <Element is={EmailSection} canvas ground="card" padding="medium">
                {element}
              </Element>
            );
        }
      }
      const wrapped = parent === ROOT_NODE && item.place !== "section";
      const tree = query.parseReactElement(element).toNodeTree();
      // The block itself is chosen, not the section made around it.
      const made = wrapped
        ? (tree.nodes[tree.rootNodeId]?.data.nodes[0] ?? tree.rootNodeId)
        : tree.rootNodeId;
      const block = tree.nodes[made];
      if (patch && block) Object.assign(block.data.props, patch);
      actions.addNodeTree(tree, parent, index);
      actions.selectNode(made);
      revealLayer(() => query.node(made).get()?.dom);
      chrome?.sheet(null);
    },
    [actions, query, chrome],
  );
}

/**
 * Puts a value in (`{{first_name}}`): where the words are being typed, at
 * the cursor; else at the end of the chosen text; else as a new line, a
 * first name as a greeting.
 */
function useInsertVariable() {
  const { actions, query } = useEditor();
  const insert = useEmailInsert();
  return (name: string) => {
    const slot = `{{${name}}}`;
    const active = document.activeElement as HTMLElement | null;
    if (active?.isContentEditable && active.closest("[data-email-root]")) {
      document.execCommand("insertText", false, slot);
      return;
    }
    const [selected] = query.getEvent("selected").all();
    const node = selected ? query.getNodes()[selected] : undefined;
    if (
      node &&
      (node.data.name === "EmailText" || node.data.name === "EmailHeading")
    ) {
      actions.setProp(selected as string, (props: Record<string, unknown>) => {
        const text = typeof props.text === "string" ? props.text : "";
        props.text = `${text.trimEnd()}${text.trim() ? " " : ""}${slot}`;
      });
      return;
    }
    insert({
      place: "block",
      make: () => (
        <Element
          is={EmailText}
          text={slot === emailFirstNameSlot ? `Hi ${slot},` : slot}
          style="body"
          align="left"
        />
      ),
    });
  };
}

/** One block to add: a click puts it next to what's chosen, or drag it in. */
function InsertRow({ item }: { item: Insertable }) {
  const { connectors } = useEditor();
  const insert = useEmailInsert();
  const Icon = item.icon;
  return (
    <PanelRow
      ref={(element: HTMLButtonElement | null) => {
        if (element) connectors.create(element, item.make());
      }}
      icon={<Icon />}
      iconClassName="text-tint"
      label={item.label}
      trailing={<Plus className="size-3" />}
      onClick={() => insert(item)}
    />
  );
}

export function EmailInsertTab({
  variables,
  selectFooter,
  cards = true,
  paywallBreak = false,
}: {
  /** The values words can hold; the action link and message have blocks. */
  variables: readonly EmailVariable[];
  selectFooter: () => void;
  /** Post and product cards: not in account mail. */
  cards?: boolean;
  /** Newsletter posts can place a paywall break block on the canvas (PRD 159, part B). */
  paywallBreak?: boolean;
}) {
  const { query } = useEditor();
  const insert = useEmailInsert();
  const putIn = useInsertVariable();
  const chips = wordVariables(variables);
  const [picking, setPicking] = useState(false);
  const addPaywallBreak = () => {
    const existing = Object.values(query.getNodes()).some(
      (node) => node.data.name === "EmailPaywallBreak",
    );
    if (existing) {
      toast.error("This post already has a paywall break.");
      return;
    }
    insert({
      place: "block",
      make: () => <Element is={EmailPaywallBreak} />,
    });
  };
  const addCard = (card: EmailCardRef) =>
    insert(
      {
        place: "block",
        make: () => (
          <Element is={EmailCard} kind={card.kind} label={card.label} />
        ),
      },
      { ref: card.ref },
    );
  return (
    <>
      <PanelSection title="Layout">
        {layout.map((item) => (
          <InsertRow key={item.id} item={item} />
        ))}
      </PanelSection>
      <PanelSection title="Content">
        {content.map((item) => (
          <InsertRow key={item.id} item={item} />
        ))}
        {paywallBreak && (
          <PanelRow
            icon={(() => {
              const Icon = emailBlockIcon("EmailPaywallBreak");
              return <Icon />;
            })()}
            iconClassName="text-tint"
            label="Paywall break"
            trailing={<Plus className="size-3" />}
            onClick={addPaywallBreak}
          />
        )}
      </PanelSection>
      {cards && (
        <PanelSection title="From your site">
          <PanelRow
            icon={<Newspaper />}
            iconClassName="text-tint"
            label="Post or product card"
            trailing={<Plus className="size-3" />}
            onClick={() => setPicking(true)}
          />
          <p className="px-2.5 pt-1 text-(--fr-text-muted) leading-[1.6]">
            Its picture, name and summary or price, drawn as it is when the
            email goes.
          </p>
          <CardPicker
            open={picking}
            onOpenChange={setPicking}
            onPick={addCard}
          />
        </PanelSection>
      )}
      {chips.length > 0 && (
        <PanelSection title="Personalise">
          <PersonaliseChips variables={chips} putIn={putIn} />
          <p className="px-2.5 pt-2 text-(--fr-text-muted) leading-[1.6]">
            {chips.length === 1 && chips[0]?.name === "first_name"
              ? "Each reader's own, or “there” when we don't have it. "
              : chips.some((variable) => variable.group)
                ? "Filled in for each email as it sends, the event's from the event it's about. "
                : "Filled in for each email as it sends. "}
            Click one while you type to put it at the cursor.
          </p>
        </PanelSection>
      )}
      <PanelSection title="Footer">
        <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
          Every email ends with one: why they're getting it and, in marketing
          email, the unsubscribe link and your postal address. Add a note of
          your own to it.
        </p>
        <PanelRow
          icon={(() => {
            const Icon = emailBlockIcon("EmailFooter");
            return <Icon />;
          })()}
          label="Select the footer"
          onClick={selectFooter}
          className="mt-1.5"
        />
      </PanelSection>
    </>
  );
}

/**
 * Personalise's values as chips: the email's own first, then an event's
 * fields under their groups (When, Where…), as the page editor lists them.
 */
function PersonaliseChips({
  variables,
  putIn,
}: {
  variables: readonly EmailVariable[];
  putIn: (name: string) => void;
}) {
  const groups: { group: string; items: EmailVariable[] }[] = [];
  for (const variable of variables) {
    const group = variable.group ?? "";
    const last = groups.at(-1);
    if (last?.group === group) last.items.push(variable);
    else groups.push({ group, items: [variable] });
  }
  return groups.map(({ group, items }) => (
    <div key={group || "own"} className={group ? "pt-2" : undefined}>
      {group && (
        <p
          data-personalise-group={group}
          className="px-2.5 pb-1 font-[550] text-(--fr-text-muted) text-[11px]"
        >
          {group}
        </p>
      )}
      <div className="flex flex-wrap gap-1.5 px-2.5">
        {items.map((variable) => {
          const Icon = variable.group ? CalendarDays : UserRound;
          return (
            <Tooltip
              key={variable.name}
              content={
                variable.hint ?? `${variable.label}, filled in as it sends`
              }
            >
              <button
                type="button"
                data-email-variable={variable.name}
                // Keeps the cursor in the words being typed.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => putIn(variable.name)}
                className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-[#0099ff1f] pr-2.5 pl-2 font-[550] text-[#0b6bcb] outline-none hover:bg-[#0099ff33] focus-visible:ring-2 focus-visible:ring-ring dark:text-[#5cb8ff]"
              >
                <Icon aria-hidden className="size-3.5 shrink-0" />
                <span className="truncate">{variable.label}</span>
                {variable.sample && (
                  <span className="truncate font-normal opacity-70">
                    e.g. {variable.sample}
                  </span>
                )}
              </button>
            </Tooltip>
          );
        })}
      </div>
    </div>
  ));
}

/** Says why something can't be added, as the page editor does. */
export const refuseInsert = (reason: string) =>
  toast.error(reason, { id: "layers" });
