/*
 * The Form block (PRD 73): a heading, a line of text and one of the forms
 * built in Admin → Forms, as a split band, a card, plain for a narrow
 * place like an overlay (PRD 79, part C), or a bar: its heading and a
 * short form on one line, for a banner (PRD 95). Visitors get the
 * published version, with its designed Thank you, Error and Closed screens
 * (PRD 87, part A) and the blocks laid out between its fields (part B);
 * the editor shows the draft, with a note when it differs from what's
 * live, or the screen the panel's switcher picks (PRD 88, part A).
 */
import { useEditor, useNode } from "@craftjs/core";
import { formScreenContent, formScreenLabels } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Eye, FilePenLine, TriangleAlert } from "lucide-react";
import { formOptions, publicFormOptions } from "../../forms/api";
import { FormRenderer } from "../../forms/renderer";
import { FormScreen } from "../../forms/screen";
import { EText, Reveal, useEditing, useSite } from "../kit/editable";
import { useFormScreen } from "../kit/form-screen";
import { defineBlock, Kicker } from "../kit/ui";
import { cx, PAD_Y, Section, WRAP } from "./pages/shared";
import "./form-bar.css";

export type FormBlockProps = {
  /** A form from Admin → Forms. */
  formId?: string;
  layout?: "split" | "card" | "plain" | "bar";
  tone?: "light" | "dark";
  kicker?: string;
  title?: string;
  /** The heading's level: h1 when the form is what the page is about. */
  heading?: "h1" | "h2";
  text?: string;
};

function LiveForm({
  formId,
  tone,
}: {
  formId: string;
  tone: "light" | "dark";
}) {
  const form = useQuery(publicFormOptions(formId));
  // On a preview link (PRD 81, part B) it runs its preview: nothing is sent.
  const { preview } = useSite();
  // Screens draw with the blocks of the page around them.
  const { query } = useEditor();
  const data = form.data;
  if (!data?.definition) return null;
  const renderer = (
    <FormRenderer
      definition={data.definition}
      formId={data.id}
      tone={tone}
      mode={preview ? "preview" : "live"}
      turnstileSiteKey={data.turnstileSiteKey}
      closed={data.status === "closed" || data.full}
      screens={data.screens}
      layout={data.layout}
      resolver={query.getOptions().resolver}
      quiz={data.quiz}
    />
  );
  return preview ? (
    <div data-preview-safe className="contents">
      {renderer}
    </div>
  ) : (
    renderer
  );
}

/** In the editor: the draft, inert, with what a visitor would see instead. */
function DraftForm({
  nodeId,
  formId,
  tone,
}: {
  nodeId: string;
  formId: string;
  tone: "light" | "dark";
}) {
  const form = useQuery({ ...formOptions(formId), retry: false });
  const [shown, show] = useFormScreen(nodeId);
  // The draft's layout draws with the page editor's blocks.
  const { query } = useEditor();
  if (form.isPending) return <EditorNote>Loading the form…</EditorNote>;
  if (!form.data)
    return (
      <EditorNote warn>
        This form was deleted. Choose another in the panel.
      </EditorNote>
    );
  const { draft, layout, status, unpublished } = form.data;
  if (shown !== "form")
    return (
      <div className="grid gap-4">
        <p
          className="t-sm flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[2px] px-3 py-2"
          style={{ background: "var(--paper)", color: "var(--muted)" }}
        >
          <Eye size={15} className="flex-none" aria-hidden="true" />
          <span className="flex-1">
            Showing its {formScreenLabels[shown]} screen
          </span>
          <button
            type="button"
            className="underline underline-offset-4"
            style={{ color: "var(--ink-2)" }}
            onClick={() => show("form")}
          >
            Show the form
          </button>
        </p>
        <FormScreen
          kind={shown}
          content={formScreenContent(shown, form.data.screens, draft.settings)}
          resolver={query.getOptions().resolver}
          tone={tone}
          onAction={() => undefined}
        />
      </div>
    );
  const note =
    status === "draft"
      ? "Not published yet: visitors won't see this form until you publish it."
      : status === "closed"
        ? "Closed: visitors see its Closed screen."
        : unpublished
          ? "Unpublished changes: visitors see the last published version."
          : null;
  return (
    <div className="grid gap-4">
      {note && <EditorNote warn>{note}</EditorNote>}
      <FormRenderer
        definition={draft}
        formId={formId}
        tone={tone}
        mode="editing"
        layout={layout}
        resolver={query.getOptions().resolver}
      />
      <a
        href={`/admin/forms/${encodeURIComponent(formId)}`}
        target="_blank"
        rel="noreferrer"
        className="t-sm inline-flex items-center gap-1.5 underline underline-offset-4"
        style={{ color: tone === "dark" ? "#fff" : "var(--ink-2)" }}
      >
        <FilePenLine size={14} aria-hidden="true" />
        Edit this form
      </a>
    </div>
  );
}

function EditorNote({ children, warn }: { children: string; warn?: boolean }) {
  return (
    <p
      className="t-sm flex items-start gap-2 rounded-[2px] px-3 py-2"
      style={{
        background: warn ? "#fffaeb" : "var(--paper)",
        color: warn ? "#93370d" : "var(--muted)",
      }}
    >
      {warn && (
        <TriangleAlert
          size={15}
          className="mt-0.5 flex-none"
          aria-hidden="true"
        />
      )}
      {children}
    </p>
  );
}

function FormView({
  formId,
  layout = "split",
  tone = "light",
  heading: level = "h2",
}: FormBlockProps) {
  const editing = useEditing();
  const { id } = useNode();
  const { formSample } = useSite();
  const dark = tone === "dark";
  const form = formId ? (
    editing ? (
      <DraftForm nodeId={id} formId={formId} tone={tone} />
    ) : (
      <LiveForm formId={formId} tone={tone} />
    )
  ) : editing ? (
    <EditorNote warn>
      Choose a form in the panel, or make a new one there.
    </EditorNote>
  ) : formSample ? (
    <FormRenderer definition={formSample} tone={tone} mode="editing" />
  ) : null;
  const plain = layout === "plain";
  // A bar (PRD 95): the heading as one line, then the form beside it.
  if (layout === "bar")
    return (
      <Section style={{ background: "transparent" }}>
        <div className="site-form-bar" data-tone={tone}>
          <EText
            path="title"
            as="p"
            className="t-body site-form-bar-title"
            style={{ color: dark ? "#fff" : "var(--ink-2)" }}
          />
          <div className="site-form-bar-form">{form}</div>
        </div>
      </Section>
    );
  const heading = (
    // Plain leaves room at the top right for an overlay's close button.
    <div className={cx("flex flex-col gap-4", plain && "pr-8")}>
      <Kicker path="kicker" tone={dark ? "light" : "dark"} />
      <EText
        path="title"
        as={level === "h1" ? "h1" : "h2"}
        multiline
        className={plain ? "t-h4" : "t-h3"}
        style={{ color: dark ? "#fff" : "var(--ink-2)" }}
      />
      <EText
        path="text"
        as="p"
        multiline
        className={plain ? "t-body" : "t-lg"}
        style={{ color: dark ? "var(--fog)" : "var(--muted)" }}
      />
    </div>
  );
  if (plain)
    return (
      <Section style={{ background: dark ? "var(--deep)" : "transparent" }}>
        <div className="flex flex-col gap-8 p-10 @max-[810px]/page:gap-6 @max-[810px]/page:p-8 @max-[480px]/page:p-6">
          {heading}
          {form}
        </div>
      </Section>
    );
  return (
    <Section
      style={{
        background: dark
          ? "var(--deep)"
          : layout === "card"
            ? "var(--paper)"
            : "#fff",
      }}
    >
      <div className={cx(WRAP, PAD_Y)}>
        {layout === "card" ? (
          <Reveal className="mx-auto max-w-[720px]">
            <div
              className="flex flex-col gap-10 rounded-(--radius) p-12 @max-[1280px]/page:p-8 @max-[810px]/page:gap-8 @max-[810px]/page:p-6"
              style={{ background: dark ? "var(--ink-2)" : "#fff" }}
            >
              {heading}
              {form}
            </div>
          </Reveal>
        ) : (
          <Reveal className="grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)] items-start gap-16 @max-[1280px]/page:gap-10 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-8">
            {heading}
            {form}
          </Reveal>
        )}
      </div>
    </Section>
  );
}

export const Form = defineBlock(FormView, {
  label: "Form",
  fields: [
    { type: "form", key: "formId", label: "Form" },
    {
      type: "choice",
      key: "layout",
      label: "Layout",
      options: [
        ["split", "Split"],
        ["card", "Card"],
        ["plain", "Plain"],
        ["bar", "Bar"],
      ],
    },
    {
      type: "choice",
      key: "tone",
      label: "Colour",
      options: [
        ["light", "Light"],
        ["dark", "Dark"],
      ],
    },
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    {
      type: "choice",
      key: "heading",
      label: "Heading level",
      options: [
        ["h2", "Section heading"],
        ["h1", "Page title"],
      ],
    },
    { type: "text", key: "text", label: "Text", multiline: true },
  ],
});
