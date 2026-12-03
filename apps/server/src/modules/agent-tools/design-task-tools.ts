/*
 * Explore for agents (PRD 109): the admin's own agent picks up the design
 * tasks an admin asked for, reads everything about the component in one
 * call, saves variants and says how it went. Admins only: viewers, members
 * and signed-out callers are refused by every one of them. The two writers
 * are off until an admin turns them on (or asks for approval), like every
 * tool that writes. What an agent saves is untrusted input: a reusable
 * component's variants are checked layer by layer, then saved through the
 * components module, whose checks (componentDataSchema, unsafeComponentLink)
 * every component save goes through; they're drafts, so no page changes
 * until an admin applies and publishes one. Ship's Open a pull request
 * tasks (PRD 112, part B) are listed here too, and read with
 * get_review_bundle (ship-tools.ts).
 */
import { randomBytes } from "node:crypto";
import {
  activeProps,
  applyOverrides,
  breakpoints,
  type ComponentVariant,
  codeVariantPathIssue,
  codeVariantsFolder,
  componentLimits,
  type DesignRecord,
  type DesignTask,
  type DesignTaskFile,
  designTargetId,
  designTargetKind,
  designTaskIdSchema,
  designTaskPresetLabels,
  designTaskPrompt,
  freeName,
  importBlocks,
  newComponentPathIssue,
  primitiveNames,
  primitiveTags,
  reviewBoardPath,
  saveComponentVariantsSchema,
  styleKeys,
  styleStates,
  updateDesignTaskSchema,
  variantNameIssue,
} from "@repo/contracts";
import { z } from "zod";
import type { Components } from "../components/service.js";
import type { Design } from "../design/service.js";
import type { DesignTasks } from "../design-tasks/service.js";
import type { SiteStylesStore } from "../site-styles/service.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  inputJsonSchema,
  noInput,
} from "./registry.js";
import { inlineBudget, withImages } from "./tool-images.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

/** The app's theme tokens, which UI kit and feature components draw with. */
const tokensFile = "packages/ui/src/tokens.css";

type Deps = {
  tasks?: DesignTasks;
  components?: Pick<Components, "get" | "list" | "update">;
  design?: Pick<Design, "manifest" | "pages">;
  siteStyles?: Pick<SiteStylesStore, "state">;
  origin?: string;
};

const contextInputSchema = z
  .object({
    taskId: designTaskIdSchema.optional(),
    target: z
      .string()
      .max(120)
      .optional()
      .describe(
        "A component view's id without a task: component:<id> (list_components) or a design record's id (get_design_map), e.g. ui:Button",
      ),
  })
  .strict()
  .refine(
    (input) => Boolean(input.taskId) !== Boolean(input.target),
    "Send a taskId, or a target",
  );

const blockNames = (tree: Record<string, { type: { resolvedName: string } }>) =>
  [
    ...new Set(Object.values(tree).map((node) => node.type.resolvedName)),
  ].sort();

/** A variant id that's free on the component: letters, digits, - and _. */
const newVariantId = () => `v${randomBytes(6).toString("base64url")}`;

export function designTaskTools({
  tasks,
  components,
  design,
  siteStyles,
  origin,
}: Deps): AgentTool[] {
  const service = () => {
    if (!tasks)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Design tasks aren't available here",
        503,
      );
    return tasks;
  };
  const componentService = () => {
    if (!components)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Components aren't available here",
        503,
      );
    return components;
  };
  const absolute = (url: string) => (origin ? `${origin}${url}` : url);
  const viewOf = (target: string | null) =>
    absolute(
      target
        ? `/admin/design/c/${encodeURIComponent(target)}?panel=explore`
        : "/admin/design?view=explore",
    );
  /** Where a task shows: its component's view, or a ship task's board. */
  const taskView = (task: Pick<DesignTask, "target" | "board">) =>
    task.board ? absolute(reviewBoardPath(task.board)) : viewOf(task.target);
  /** A ship task (PRD 112, part B) is read with get_review_bundle. */
  const notShip = (task: DesignTask) => {
    if (task.preset === "ship")
      throw new AgentToolFailure(
        "INVALID_INPUT",
        "This task asks for a pull request: read it with get_review_bundle, open the pull request from your branch, then report its address with update_design_task (prUrl)",
        400,
      );
  };
  const summary = (task: DesignTask) => ({
    id: task.id,
    target: task.target,
    name: task.targetName,
    preset: task.preset,
    asks: designTaskPresetLabels[task.preset],
    count: task.count,
    text: task.text,
    status: task.status,
    note: task.note,
    inView: task.view,
    image: Boolean(task.image),
    screenshots: task.screenshots.length,
    // Part B: what's attached, what the admin discarded (delete it) and
    // an Apply task's variant.
    files: task.files.map((file) => file.path),
    discarded: task.discarded,
    ...(task.applyFrom ? { applyFrom: task.applyFrom } : {}),
    // PRD 112, part B: a pull request's board and the address reported.
    ...(task.preset === "ship" ? { board: task.board, prUrl: task.prUrl } : {}),
    askedBy: task.createdBy?.name ?? null,
    createdAt: task.createdAt,
  });

  async function record(target: string): Promise<DesignRecord | null> {
    const manifest = await design?.manifest();
    return manifest?.records.find((each) => each.id === target) ?? null;
  }

  /** Everything about a reusable component an agent needs to vary it. */
  async function siteComponent(id: string) {
    const list = componentService();
    const [component, all, styles] = await Promise.all([
      list.get(id),
      list.list(),
      siteStyles?.state(),
    ]);
    const listed = all.components.find((each) => each.id === id);
    const blocks = blockNames(component.tree);
    return {
      component: {
        kind: "component" as const,
        id: component.id,
        name: component.name,
        updatedAt: component.updatedAt,
        publishedAt: component.publishedAt,
        hasUnpublishedChanges: component.hasUnpublishedChanges,
        tree: component.tree,
        props: activeProps(component),
        variants: component.variants,
      },
      // The layers' block types: a site section's props as JSON Schema from
      // the block catalogue, a primitive's tags and styles. What an
      // override may set; a value keeps the kind the main's has.
      schema: blocks.map((name) => {
        if (Object.hasOwn(importBlocks, name)) {
          const block = importBlocks[name as keyof typeof importBlocks];
          return {
            block: name,
            about: block.about,
            props: inputJsonSchema(block.props),
          };
        }
        const tags = (primitiveTags as Record<string, readonly string[]>)[name];
        return {
          block: name,
          ...(tags ? { tags } : {}),
          ...((primitiveNames as readonly string[]).includes(name)
            ? { styles: "style" }
            : {}),
        };
      }),
      styles: {
        at: [...breakpoints, ...styleStates],
        keys: styleKeys,
        about:
          "A primitive layer's look is style.<at>.<key>, e.g. style.desktop.color or style.hover.backgroundColor: CSS values, no url() or other loads. Phone and tablet change what desktop sets.",
      },
      // A reusable component's states are its variants; Default is the main.
      states: [
        { id: null, name: "Default" },
        ...component.variants.map((variant) => ({
          id: variant.id,
          name: variant.name,
          draft: variant.draft,
          ...(variant.note ? { note: variant.note } : {}),
        })),
      ],
      tokens: {
        siteStyles: styles?.draft ?? null,
        about:
          "Site blocks draw with the site's styles (Admin → Pages → Styles): its fonts, colours and sizes. A variant changes a layer's own settings; it can't change the site's styles.",
      },
      usage: {
        pages: listed?.usage ?? [],
        elsewhere: listed?.elsewhere ?? null,
      },
      save: "save_component_variants with variants: each a name, a one-line rationale (note) and overrides { layer, prop, value } on the main's layers (layer ids from component.tree). Saved as draft variants: no page changes until an admin applies one and publishes the component.",
    };
  }

  /** Everything about a code component, from the design manifest. */
  async function codeComponent(target: string, task: DesignTask | null) {
    const manifest = await design?.manifest();
    if (!manifest)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "The design manifest hasn't been built. Run pnpm design:manifest.",
        503,
      );
    const found = manifest.records.find((each) => each.id === target);
    if (!found)
      throw new AgentToolFailure("NOT_FOUND", "No such component", 404);
    const pages = found.kind === "block" ? ((await design?.pages()) ?? []) : [];
    return {
      component: {
        kind: found.kind,
        id: found.id,
        name: found.name,
        code: found.code,
        file: found.file,
        line: found.line,
        ...(found.about ? { about: found.about } : {}),
        props: found.props,
        moreProps: found.moreProps,
      },
      variantsFolder: codeVariantsFolder(found.file),
      // Part B: the variants already written for the task, the ones the
      // admin discarded (delete them), and an Apply task's variant.
      variants: {
        attached: task?.files ?? [],
        discarded: task?.discarded ?? [],
        ...(task?.applyFrom ? { apply: task.applyFrom } : {}),
        about:
          "Each variant file exports a component under the same name as the original (or as its default export), with the same props. The component's view draws them beside Current, through hot reload in development.",
      },
      states: {
        workshop: task?.view.states ?? [],
        focused: task?.view.state ?? null,
        about:
          found.kind === "block"
            ? "A site block's states: default (what Insert drops in), example (the block catalogue's) and empty (its schema's defaults)."
            : `Its workshop file beside it (${found.file.replace(/\.[^.]+$/, ".workshop.tsx")}, or the UI kit's workshops) lists its states.`,
      },
      tokens: {
        file: tokensFile,
        about:
          found.kind === "block"
            ? "Site blocks draw with the site's styles (Admin → Pages → Styles) over the app's tokens."
            : "The app's theme tokens as CSS custom properties, light and dark. Use them, not raw values.",
        ...(found.kind === "block" && siteStyles
          ? { siteStyles: (await siteStyles.state()).draft }
          : {}),
      },
      usage:
        found.kind === "block"
          ? {
              pages: pages
                .filter((page) =>
                  page.nodes.some((node) => node.block === found.code),
                )
                .map((page) => page.path),
            }
          : {
              files: found.uses,
              routes: manifest.records
                .filter((each) => each.renders.includes(found.id))
                .map((each) => each.path ?? each.id),
            },
      save: task?.applyFrom
        ? `Make ${task.applyFrom} the baseline in ${found.file}, keeping its exports, props and workshop states, then delete ${codeVariantsFolder(found.file)} with every variant in it. Set the task done with update_design_task when it's on your branch.`
        : `Write each variant as ${codeVariantsFolder(found.file)}<slug>.tsx, exporting a component with the same props under the same name (${found.code}), never over the original. Then attach them with save_component_variants (files: path, name, note).`,
    };
  }

  return [
    defineTool({
      name: "list_design_tasks",
      title: "List design tasks",
      description:
        "Lists the design tasks admins asked for in Admin → Design → Explore and Ship that are still open (waiting, in progress or needing their input), and closed ones with variant files the admin discarded (only to delete them), oldest first: the component (target and name), what's asked (generate alternatives, polish, match a screenshot or a Figma frame, show all states, try a new feature, apply a code variant as the baseline, open a pull request), how many variants, the admin's words, the files attached and any the admin discarded (delete those), and a prompt that says what to do. Read one with get_component_context, or an Open a pull request task with get_review_bundle.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      viewers: false,
      async handler() {
        const open = await service().open();
        return {
          tasks: open.map((task) => ({
            ...summary(task),
            prompt: designTaskPrompt(task),
            view: taskView(task),
          })),
        };
      },
    }),
    defineTool({
      name: "get_component_context",
      title: "Get a component's context",
      description:
        "Everything about a design task's component in one call: for a reusable component its layers (a Craft.js tree), props, variants and the props schema of each block it's made of; for a code component its file, line, props and the folder its variants go in. Then its states, the tokens and site styles, where it's used, and the task's images (the reference to match and screenshots of the component at the widths in view), inline as images over MCP and as admin-only URLs. Give a taskId from list_design_tasks, or a target without one.",
      audience: "admin",
      input: contextInputSchema,
      annotations: readOnly,
      viewers: false,
      async handler(input) {
        const task = input.taskId ? await service().get(input.taskId) : null;
        if (task) notShip(task);
        const target = task ? task.target : (input.target ?? null);
        if (target !== null && !designTargetKind(target))
          throw new AgentToolFailure(
            "INVALID_INPUT",
            "A target is component:<id> or a design record's id, like ui:Button",
            400,
          );
        const about =
          target === null
            ? {
                component: null,
                tokens: {
                  file: tokensFile,
                  siteStyles: siteStyles
                    ? (await siteStyles.state()).draft
                    : null,
                },
                save: "This task asks for a new component: write it as one .tsx file in packages/ui/src/components/ or apps/web/src/features/<area>/, with a <name>.workshop.tsx beside it whose states draw it with sample props, listed in uiWorkshopFiles (packages/ui/src/workshops.ts) or featureWorkshopFiles (apps/web/src/features/design/feature-workshops.ts). Attach it with save_component_variants (files: its path, its export's name, a one-line note): the task then opens it in the workshop. Set the task done with update_design_task.",
              }
            : designTargetKind(target) === "component"
              ? await siteComponent(designTargetId(target))
              : await codeComponent(target, task);
        const images = task
          ? [...(task.image ? [task.image] : []), ...task.screenshots].map(
              (image) => ({ ...image, url: absolute(image.url) }),
            )
          : [];
        const result = {
          ...(task
            ? { task: { ...summary(task), prompt: designTaskPrompt(task) } }
            : {}),
          ...about,
          images,
          view: viewOf(target),
        };
        if (!task || images.length === 0) return result;
        const inline = await service().images(task.id, inlineBudget);
        return withImages(
          result,
          inline.map((image) => ({
            data: image.data.toString("base64"),
            mimeType: "image/webp",
          })),
        );
      },
    }),
    defineTool({
      name: "save_component_variants",
      title: "Save component variants",
      description:
        "Saves what you made for a design task. For a reusable component (target component:<id>): variants, each a name, a one-line rationale (note) and overrides on the main's layers, saved as draft variants beside it; they show in the component's view as Current, 1, 2, 3, and no page changes until an admin applies one and publishes. For a code component: files, the paths of the variant files you wrote in the folder get_component_context names, each with a name and a one-line rationale; the view draws them beside Current. For Try a new feature with no component: files with the new component's .tsx path and its export's name. A name already taken gets a number. An Apply task takes nothing here: make the change, then set it done.",
      audience: "admin",
      input: saveComponentVariantsSchema,
      annotations: writes,
      async handler(input, { session, auditAlso }) {
        const task = await service().writable(input.taskId);
        notShip(task);
        const actor = session.user.id;
        if (task.preset === "apply")
          throw new AgentToolFailure(
            "INVALID_INPUT",
            `This task applies a variant: make ${task.applyFrom ?? "it"} the baseline on your branch, then set the task done with update_design_task`,
            400,
          );
        const attachFiles = async (files: DesignTaskFile[]) => {
          const saved = await service().attach(actor, task.id, { files });
          auditAlso({
            action: "design_task.updated",
            targetType: "design_task",
            targetId: task.id,
            targetLabel: task.targetName || "New component",
            details: { files: files.map((file) => file.path) },
          });
          return {
            task: { id: saved.id, status: saved.status, files: saved.files },
            view: viewOf(task.target),
            message: `Attached ${files.length} file${files.length === 1 ? "" : "s"} to the task. Set it done with update_design_task when you've finished.`,
          };
        };
        const unique = (files: DesignTaskFile[]) => {
          const paths = new Set<string>();
          for (const file of files) {
            if (paths.has(file.path))
              throw new AgentToolFailure(
                "INVALID_INPUT",
                `${file.path} is in the list twice`,
                400,
              );
            paths.add(file.path);
          }
        };

        // Try a new feature (part B): the new component's own file.
        if (!task.target) {
          if (!input.files)
            throw new AgentToolFailure(
              "INVALID_INPUT",
              "This task asks for a new component: write it in the repo, then send its path as files (path, name: its export, note)",
              400,
            );
          for (const file of input.files) {
            const issue = newComponentPathIssue(file.path);
            if (issue) throw new AgentToolFailure("INVALID_INPUT", issue, 400);
            if (!/^[A-Z][A-Za-z0-9]{0,79}$/.test(file.name))
              throw new AgentToolFailure(
                "INVALID_INPUT",
                `Name ${file.path} by its export, e.g. PlanToggle: the workshop finds it by that name`,
                400,
              );
          }
          unique(input.files);
          return attachFiles(input.files);
        }
        const kind = designTargetKind(task.target);
        if (!kind)
          throw new AgentToolFailure(
            "INVALID_INPUT",
            "This task's component can't take variants",
            400,
          );
        const id = designTargetId(task.target);

        if (kind !== "component") {
          if (!input.files)
            throw new AgentToolFailure(
              "INVALID_INPUT",
              "This task is for a code component: write the variant files, then send their paths as files",
              400,
            );
          const found = await record(task.target);
          if (!found)
            throw new AgentToolFailure(
              "NOT_FOUND",
              "The component isn't in the design manifest any more",
              404,
            );
          for (const file of input.files) {
            const issue = codeVariantPathIssue(file.path, found.file);
            if (issue) throw new AgentToolFailure("INVALID_INPUT", issue, 400);
          }
          unique(input.files);
          return attachFiles(input.files);
        }

        if (!input.variants)
          throw new AgentToolFailure(
            "INVALID_INPUT",
            "This task is for a reusable component: send variants (overrides on its main), not files",
            400,
          );
        const component = await componentService().get(id);
        if (
          component.variants.length + input.variants.length >
          componentLimits.variants
        )
          throw new AgentToolFailure(
            "INVALID_INPUT",
            `${component.name} has ${component.variants.length} variants and can hold ${componentLimits.variants}: ask the admin to discard some first`,
            400,
          );
        const added: ComponentVariant[] = [];
        for (const [index, variant] of input.variants.entries()) {
          const label = `Variant ${index + 1} (${variant.name})`;
          const { dropped, refused } = applyOverrides(
            component.tree,
            variant.overrides,
          );
          if (dropped[0])
            throw new AgentToolFailure(
              "INVALID_INPUT",
              `${label}: there's no layer ${dropped[0].layer} in the main to change (use a layer id from its tree, not ROOT)`,
              400,
            );
          if (refused[0])
            throw new AgentToolFailure(
              "INVALID_INPUT",
              `${label}: ${refused[0].layer} can't take ${refused[0].prop} as given (a value of another kind, a style the editor can't draw, or a link the site refuses)`,
              400,
            );
          const taken = [...component.variants, ...added];
          const name = variantNameIssue(variant.name, taken)
            ? freeName(
                variant.name.trim().toLowerCase() === "default"
                  ? `${variant.name} variant`
                  : variant.name,
                taken,
              )
            : variant.name.trim();
          added.push({
            id: newVariantId(),
            name,
            overrides: variant.overrides,
            draft: true,
            note: variant.note,
          });
        }
        // Through the components module, so its checks run as every save's
        // do: the whole draft, each variant's links included.
        const saved = await componentService().update(actor, id, {
          variants: [...component.variants, ...added],
          baseUpdatedAt: input.baseUpdatedAt ?? component.updatedAt,
        });
        const ids = added.map((variant) => variant.id);
        const updated = await service().attach(actor, task.id, {
          variants: ids,
        });
        auditAlso({
          action: "component.variants_saved",
          targetType: "component",
          targetId: saved.id,
          targetLabel: saved.name,
          details: { task: task.id, variants: ids },
        });
        return {
          task: { id: updated.id, status: updated.status },
          component: {
            id: saved.id,
            name: saved.name,
            updatedAt: saved.updatedAt,
          },
          variants: added.map(({ id: variantId, name, note }) => ({
            id: variantId,
            name,
            note,
          })),
          view: viewOf(task.target),
          message: `Saved ${added.length} draft variant${added.length === 1 ? "" : "s"} on ${saved.name}. No page changes until an admin applies one and publishes. Set the task done with update_design_task when you've finished.`,
        };
      },
    }),
    defineTool({
      name: "update_design_task",
      title: "Update a design task",
      description:
        "Says how a design task is going: in_progress when you start, needs_input with your question as the note when you need something from the admin, done with a note on what you made when you finish (and once you've deleted any files the admin discarded). For an Open a pull request task, send prUrl, the pull request's https address, with done: its review board links it. A closed task stays closed: on one listed for its discarded files, done (once they're deleted) drops them from it.",
      audience: "admin",
      input: updateDesignTaskSchema,
      annotations: writes,
      async handler(input, { session, auditAlso }) {
        const saved = await service().agentUpdate(
          session.user.id,
          input.taskId,
          input.status,
          input.note,
          input.prUrl,
        );
        auditAlso({
          action: "design_task.updated",
          targetType: "design_task",
          targetId: saved.id,
          targetLabel: saved.targetName,
          // That one came, not the address: it names its owner on GitHub,
          // and the task holds it.
          details: {
            status: saved.status,
            ...(input.prUrl && { prUrl: true }),
          },
        });
        return {
          task: {
            id: saved.id,
            status: saved.status,
            note: saved.note,
            ...(saved.preset === "ship" ? { prUrl: saved.prUrl } : {}),
          },
          view: taskView(saved),
        };
      },
    }),
  ];
}
