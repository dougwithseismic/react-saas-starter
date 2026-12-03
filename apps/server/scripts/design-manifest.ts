/*
 * The design manifest (PRD 107): every app route, site block, UI kit
 * component and feature component (PRD 108, part C1), with its file and
 * line, a props summary and what it renders, read from the code with the
 * TypeScript compiler API already installed.
 *
 *   pnpm design:manifest            writes apps/server/dist/design-manifest.json
 *   tsx scripts/design-manifest.ts --out <file>
 *
 * The server build runs it after tsdown, so the file ships in dist; the dev
 * server reruns it when the code changes (src/modules/design/manifest.ts).
 * It records paths and line numbers, never a file's contents.
 */
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  basicBlockNames,
  componentBlockNames,
  type DesignManifest,
  type DesignProp,
  type DesignRecord,
  experimentBlockNames,
  importBlocks,
  isVariantFile,
  layoutBlockNames,
  lockBlockNames,
  sitePartBlockNames,
  starterBlockNames,
} from "@repo/contracts";
import {
  type ArrayLiteralExpression,
  type CallExpression,
  type Expression,
  isArrayLiteralExpression,
  isArrowFunction,
  isAsExpression,
  isBinaryExpression,
  isCallExpression,
  isExportAssignment,
  isExportDeclaration,
  isExpressionStatement,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isImportDeclaration,
  isJsxAttribute,
  isJsxExpression,
  isJsxOpeningElement,
  isJsxSelfClosingElement,
  isNamedImports,
  isNoSubstitutionTemplateLiteral,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isSatisfiesExpression,
  isShorthandPropertyAssignment,
  isSpreadAssignment,
  isStringLiteral,
  isTemplateExpression,
  isTypeReferenceNode,
  isVariableDeclaration,
  isVariableStatement,
  type Node,
  type ObjectLiteralExpression,
  type SourceFile,
  SyntaxKind,
  type VariableDeclaration,
} from "typescript/unstable/ast";
import {
  API,
  type Checker,
  type Project,
  SignatureKind,
  SymbolFlags,
  type Symbol as TsSymbol,
  type Type,
  TypeFlags,
} from "typescript/unstable/sync";

export const repoRoot = resolve(import.meta.dirname, "../../..");
export const defaultManifestFile = resolve(
  import.meta.dirname,
  "../dist/design-manifest.json",
);

/** Props listed per record; the rest are counted in `moreProps`. */
const propLimit = 40;
const typeLimit = 100;
/** Literals listed for a union (PRD 108, part B's props panel). */
const valueLimit = 40;
/** Routes a route's page links to (PRD 107, part C). */
const linkLimit = 60;

const blockGroups: [readonly string[], string][] = [
  [basicBlockNames, "Basic"],
  [layoutBlockNames, "Layout"],
  [sitePartBlockNames, "Header and footer"],
  [experimentBlockNames, "Experiments"],
  [lockBlockNames, "Members-only"],
  [starterBlockNames, "Overlays"],
];

/**
 * Resolver entries left out of the site blocks. A component instance
 * (PRD 78) draws its component's layers and nothing of its own, so drawn
 * alone it's an empty frame; the components themselves are PRD 109's.
 */
export const unlistedBlocks: ReadonlySet<string> = new Set(componentBlockNames);

type Draft = Omit<DesignRecord, "renders" | "uses"> & {
  renders?: string[];
};

/** Builds the manifest from the code under `root`. Takes a second or two. */
export function buildDesignManifest(root = repoRoot): DesignManifest {
  const api = new API({ cwd: root });
  try {
    const snapshot = api.updateSnapshot({
      openProjects: [resolve(root, "apps/web/tsconfig.json")],
    });
    const project = snapshot.getProjects()[0];
    if (!project) throw new Error("Couldn't open apps/web/tsconfig.json");
    const reader = new Reader(root, project);
    // The UI kit first: routes keep only the names it exports. Blocks and
    // routes before features, which leave out what those already list.
    const ui = reader.uiKit();
    const blocks = reader.blocks();
    const routes = reader.routes();
    const features = reader.features(blocks, routes);
    const uses = reader.uiUses();
    const records: DesignRecord[] = [
      ...routes.map((record) => ({
        ...record,
        renders: record.renders ?? [],
        uses: 0,
      })),
      ...blocks.map((record) => ({ ...record, renders: [], uses: 0 })),
      ...ui.map((record) => ({
        ...record,
        renders: [],
        uses: uses.get(record.code) ?? 0,
      })),
      ...features,
    ];
    return { version: 1, generatedAt: new Date().toISOString(), records };
  } finally {
    api.close();
  }
}

/** "SiteNav" → "Site nav". */
function humanize(name: string) {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function strip(node: Expression): Expression {
  let current = node;
  while (
    isAsExpression(current) ||
    isSatisfiesExpression(current) ||
    isParenthesizedExpression(current) ||
    current.kind === SyntaxKind.NonNullExpression
  )
    current = (current as unknown as { expression: Expression }).expression;
  return current;
}

function nameText(node: Node | undefined): string | undefined {
  if (!node) return undefined;
  if (isIdentifier(node)) return node.text;
  if (isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node))
    return node.text;
  return undefined;
}

function propertyOf(object: ObjectLiteralExpression, name: string) {
  for (const property of object.properties)
    if (isPropertyAssignment(property) && nameText(property.name) === name)
      return strip(property.initializer);
  return undefined;
}

function stringOf(node: Expression | undefined) {
  return node &&
    (isStringLiteral(node) || isNoSubstitutionTemplateLiteral(node))
    ? node.text
    : undefined;
}

/**
 * A union of string or number literals (a variant's names), whole, leaving
 * out null and undefined; anything else in it (a boolean, an object) and
 * it's not one.
 */
function literals(type: Type): (string | number)[] | undefined {
  if (!type.isUnionType()) return undefined;
  const values: (string | number)[] = [];
  for (const member of type.getTypes() ?? []) {
    if (member.flags & (TypeFlags.Null | TypeFlags.Undefined)) continue;
    if (!member.isStringLiteralType() && !member.isNumberLiteralType())
      return undefined;
    const value = member.value;
    if (typeof value !== "string" && typeof value !== "number")
      return undefined;
    values.push(value);
  }
  return values.length > 1 ? values.slice(0, valueLimit) : undefined;
}

function walk(node: Node, visit: (node: Node) => void) {
  visit(node);
  node.forEachChild((child) => {
    walk(child, visit);
    return undefined;
  });
}

function variable(file: SourceFile, name: string) {
  for (const statement of file.statements)
    if (isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations)
        if (nameText(declaration.name) === name) return declaration;
  return undefined;
}

const hasModifier = (node: Node, kind: SyntaxKind) =>
  (node as { modifiers?: readonly Node[] }).modifiers?.some(
    (modifier) => modifier.kind === kind,
  ) ?? false;

// What wraps a component and is still one.
const componentWrappers = new Set(["memo", "forwardRef", "lazy"]);

/**
 * A file's named exports that are components: a PascalCase function, or a
 * const holding an arrow, a function or `memo`/`forwardRef`/`lazy` of one.
 * Constants (`WRAP`), contexts and default exports are left out.
 */
function exportedComponents(file: SourceFile) {
  const out: [string, Node][] = [];
  const pascal = (name: string | undefined): name is string =>
    name !== undefined && /^[A-Z]/.test(name) && !/^[A-Z0-9_]+$/.test(name);
  for (const statement of file.statements) {
    if (
      !hasModifier(statement, SyntaxKind.ExportKeyword) ||
      hasModifier(statement, SyntaxKind.DefaultKeyword)
    )
      continue;
    if (isFunctionDeclaration(statement)) {
      const name = nameText(statement.name);
      if (pascal(name) && statement.body) out.push([name, statement]);
      continue;
    }
    if (!isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const name = nameText(declaration.name);
      const value = declaration.initializer && strip(declaration.initializer);
      if (!pascal(name) || !value) continue;
      if (isArrowFunction(value) || isFunctionExpression(value))
        out.push([name, declaration]);
      else if (isCallExpression(value)) {
        const callee = strip(value.expression);
        const called = isPropertyAccessExpression(callee)
          ? nameText(callee.name)
          : nameText(callee);
        if (called && componentWrappers.has(called))
          out.push([name, declaration]);
      }
    }
  }
  return out;
}

/** "agent-tools" → "Agent tools". */
const folderName = (folder: string) => humanize(folder.replaceAll("-", " "));

type Value = string | Record<string, string>;
type Found = { modules: string[]; ui: Set<string>; code?: string };
type Imports = {
  files: string[];
  ui: string[];
  /** Named imports from the web app's own files: `<path>#<name>`. */
  named: string[];
};

class Reader {
  private readonly checker: Checker;
  private readonly files: Set<string>;
  private readonly webSrc: string;
  private readonly routerFile: string;
  private readonly importCache = new Map<string, Imports>();
  private readonly craftCache = new Map<string, Map<string, string>>();
  private uiNames = new Set<string>();
  /** Each route record's page modules, for the feature components it uses. */
  private readonly routeModules = new Map<string, string[]>();
  private readonly linkCache = new Map<string, Set<string>>();

  constructor(
    private readonly root: string,
    private readonly project: Project,
  ) {
    this.checker = project.checker;
    this.files = new Set(project.program.getSourceFileNames());
    this.webSrc = resolve(root, "apps/web/src");
    this.routerFile = resolve(this.webSrc, "app/router.tsx");
  }

  private file(path: string) {
    const file = this.project.program.getSourceFile(path);
    if (!file) throw new Error(`${this.rel(path)} isn't in the web project`);
    return file;
  }

  private rel(path: string) {
    return relative(this.root, path).split(sep).join("/");
  }

  private where(node: Node) {
    const file = node.getSourceFile();
    return {
      file: this.rel(file.fileName),
      line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
    };
  }

  private declarationOf(symbol: TsSymbol | undefined): Node | undefined {
    if (!symbol) return undefined;
    const target =
      symbol.flags & SymbolFlags.Alias
        ? this.checker.getAliasedSymbol(symbol)
        : symbol;
    if (this.checker.isUnknownSymbol(target)) return undefined;
    const handle = target.valueDeclaration ?? target.declarations[0];
    return handle?.resolve(this.project);
  }

  private declarationAt(node: Node) {
    return this.declarationOf(this.checker.getSymbolAtLocation(node));
  }

  /* Props ------------------------------------------------------------ */

  private propsType(node: Node, depth = 0): Type | undefined {
    if (depth > 3) return undefined;
    if (
      isFunctionDeclaration(node) ||
      isArrowFunction(node) ||
      isFunctionExpression(node)
    ) {
      const parameter = node.parameters[0];
      if (!parameter) return undefined;
      return parameter.type
        ? this.checker.getTypeFromTypeNode(parameter.type)
        : this.checker.getTypeAtLocation(parameter);
    }
    if (isVariableDeclaration(node)) {
      const annotation = node.type;
      if (
        annotation &&
        isTypeReferenceNode(annotation) &&
        annotation.typeArguments?.[0]
      )
        return this.checker.getTypeFromTypeNode(annotation.typeArguments[0]);
      if (node.initializer)
        return this.propsTypeOf(strip(node.initializer), depth);
    }
    return undefined;
  }

  private propsTypeOf(expression: Expression, depth: number): Type | undefined {
    if (isArrowFunction(expression) || isFunctionExpression(expression))
      return this.propsType(expression, depth);
    if (isIdentifier(expression)) {
      const declaration = this.declarationAt(expression);
      return declaration && this.propsType(declaration, depth + 1);
    }
    if (isCallExpression(expression)) {
      // forwardRef<Ref, Props>(…), memo(…), defineBlock(View, …)
      const callee = strip(expression.expression);
      const name = isPropertyAccessExpression(callee)
        ? nameText(callee.name)
        : nameText(callee);
      if (name === "forwardRef" && expression.typeArguments?.[1])
        return this.checker.getTypeFromTypeNode(expression.typeArguments[1]);
      const first = expression.arguments[0];
      if (first) return this.propsTypeOf(strip(first), depth + 1);
    }
    return undefined;
  }

  private props(declaration: Node | undefined) {
    if (!declaration) return { props: [], moreProps: 0 };
    let type = this.propsType(declaration);
    if (
      !type &&
      (isVariableDeclaration(declaration) ||
        isFunctionDeclaration(declaration)) &&
      declaration.name
    ) {
      const own = this.checker.getTypeAtLocation(declaration.name);
      const signature =
        own && this.checker.getSignaturesOfType(own, SignatureKind.Call)[0];
      type = signature && this.checker.getParameterType(signature, 0);
    }
    if (!type) return { props: [], moreProps: 0 };
    const symbols = this.checker.getPropertiesOfType(type);
    const own = symbols.filter((symbol) =>
      symbol.declarations.some(
        (handle) => !handle.path.includes("/node_modules/"),
      ),
    );
    const listed = own.slice(0, propLimit);
    const types = listed.length ? this.checker.getTypeOfSymbol(listed) : [];
    const props: DesignProp[] = listed.map((symbol, index) => {
      const optional = (symbol.flags & SymbolFlags.Optional) !== 0;
      const found = types[index];
      let text = found ? this.checker.typeToString(found) : "unknown";
      if (optional) text = text.replace(/ \| undefined$/, "");
      if (text.length > typeLimit) text = `${text.slice(0, typeLimit - 1)}…`;
      const values = found && literals(found);
      return {
        name: symbol.name,
        type: text,
        optional,
        ...(values ? { values } : {}),
      };
    });
    return { props, moreProps: symbols.length - props.length };
  }

  /* Site blocks ------------------------------------------------------ */

  /** The editor's resolver (apps/web/src/features/site/resolver.ts), walked. */
  blocks(): Draft[] {
    const resolverFile = resolve(this.webSrc, "features/site/resolver.ts");
    const resolver = variable(this.file(resolverFile), "resolver");
    const entries = new Map<string, Node | undefined>();
    if (resolver?.initializer)
      this.collect(strip(resolver.initializer), entries, 0);
    const catalogue = importBlocks as Record<
      string,
      { about: string; example?: unknown }
    >;
    const drafts: Draft[] = [];
    for (const [name, declaration] of entries) {
      if (!declaration || unlistedBlocks.has(name)) continue;
      const group =
        blockGroups.find(([names]) => names.includes(name))?.[1] ??
        "Site sections";
      const entry = catalogue[name];
      drafts.push({
        id: `block:${name}`,
        kind: "block",
        name: this.blockLabel(name, declaration),
        code: name,
        group,
        ...this.where(declaration),
        ...this.props(declaration),
        ...(entry ? { about: entry.about, example: "example" in entry } : {}),
      });
    }
    return drafts;
  }

  private collect(
    node: Expression,
    entries: Map<string, Node | undefined>,
    depth: number,
  ) {
    if (!isObjectLiteralExpression(node) || depth > 4) return;
    for (const property of node.properties) {
      if (isSpreadAssignment(property)) {
        const declaration = this.declarationAt(strip(property.expression));
        if (
          declaration &&
          isVariableDeclaration(declaration) &&
          declaration.initializer
        )
          this.collect(strip(declaration.initializer), entries, depth + 1);
      } else if (isShorthandPropertyAssignment(property)) {
        const name = nameText(property.name);
        if (name)
          entries.set(
            name,
            this.declarationOf(
              this.checker.getShorthandAssignmentValueSymbol(property),
            ),
          );
      } else if (isPropertyAssignment(property)) {
        const name = nameText(property.name);
        if (name)
          entries.set(name, this.declarationAt(strip(property.initializer)));
      }
    }
  }

  /** `defineBlock(View, { label })`, `X.craft = { displayName }`, or the name. */
  private blockLabel(name: string, declaration: Node) {
    if (isVariableDeclaration(declaration) && declaration.initializer) {
      const value = strip(declaration.initializer);
      if (isCallExpression(value))
        for (const argument of value.arguments.slice(1)) {
          const config = strip(argument);
          if (isObjectLiteralExpression(config)) {
            const label = stringOf(propertyOf(config, "label"));
            if (label) return label;
          }
        }
    }
    const own =
      (isVariableDeclaration(declaration) ||
        isFunctionDeclaration(declaration)) &&
      nameText(declaration.name);
    const names = this.craftNames(declaration.getSourceFile());
    return names.get(own || name) ?? humanize(name);
  }

  private craftNames(file: SourceFile) {
    const cached = this.craftCache.get(file.fileName);
    if (cached) return cached;
    const names = new Map<string, string>();
    for (const statement of file.statements) {
      if (!isExpressionStatement(statement)) continue;
      const assignment = statement.expression;
      if (
        !isBinaryExpression(assignment) ||
        assignment.operatorToken.kind !== SyntaxKind.EqualsToken
      )
        continue;
      const target = assignment.left;
      const value = strip(assignment.right);
      if (
        isPropertyAccessExpression(target) &&
        nameText(target.name) === "craft" &&
        isObjectLiteralExpression(value)
      ) {
        const owner = nameText(target.expression);
        const label = stringOf(propertyOf(value, "displayName"));
        if (owner && label) names.set(owner, label);
      }
    }
    this.craftCache.set(file.fileName, names);
    return names;
  }

  /* UI kit ----------------------------------------------------------- */

  /** Every PascalCase value `packages/ui` exports. */
  uiKit(): Draft[] {
    const index = this.file(resolve(this.root, "packages/ui/src/index.tsx"));
    const module = this.checker.getSymbolAtLocation(index);
    const exports = module ? this.checker.getExportsOfModule(module) : [];
    const drafts: Draft[] = [];
    for (const symbol of exports) {
      if (!/^[A-Z]/.test(symbol.name)) continue;
      const target =
        symbol.flags & SymbolFlags.Alias
          ? this.checker.getAliasedSymbol(symbol)
          : symbol;
      if (
        !(
          target.flags &
          (SymbolFlags.Function | SymbolFlags.Variable | SymbolFlags.Class)
        )
      )
        continue;
      const declaration = this.declarationOf(symbol);
      if (!declaration) continue;
      const file = declaration.getSourceFile().fileName;
      const stem = basename(file).replace(/\.tsx?$/, "");
      drafts.push({
        id: `ui:${symbol.name}`,
        kind: "ui",
        name: symbol.name,
        code: symbol.name,
        group: stem === "index" ? "Kit" : humanize(stem),
        ...this.where(declaration),
        ...this.props(declaration),
      });
    }
    this.uiNames = new Set(drafts.map((draft) => draft.code));
    return drafts.sort(
      (a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name),
    );
  }

  /**
   * The web app's own files: not its tests, workshop files or an agent's
   * variants (PRD 109, part B), which are drafts beside a component rather
   * than the product, and would otherwise change its feature id.
   */
  private appFiles() {
    return [...this.files].filter(
      (file) =>
        file.startsWith(`${this.webSrc}/`) &&
        !/\.(test|workshop)\.tsx?$/.test(file) &&
        !isVariantFile(file),
    );
  }

  /** How many of the app's files import each UI kit component. */
  uiUses() {
    return this.importCounts("ui");
  }

  /** How many of the app's files import each of `field`'s names. */
  private importCounts(field: "ui" | "named") {
    const uses = new Map<string, number>();
    for (const file of this.appFiles())
      for (const name of new Set(this.imports(file)[field]))
        uses.set(name, (uses.get(name) ?? 0) + 1);
    return uses;
  }

  /* Feature components (PRD 108, part C1) ----------------------------- */

  /**
   * The components exported under apps/web/src/features (see
   * `exportedComponents`) that have a workshop: a colocated
   * `<file>.workshop.tsx` whose default export has an entry under the
   * component's name. Not the design workspace's own, a site block (a
   * `block` record) or a route's page (a `route` record). `uses` counts the
   * app's files that import it, as the UI kit's do.
   *
   * An id is `feature:<Name>`. A name exported by more than one file gets
   * the folders that tell them apart (`feature:admin.Tile`), counted over
   * every feature component, with a workshop or not, so an id stays put as
   * workshops are added. Fills in the routes' `renders`.
   */
  features(blocks: readonly Draft[], routes: Draft[]): DesignRecord[] {
    const featuresDir = `${this.webSrc}/features/`;
    const taken = new Set([
      ...blocks.map((draft) => `${draft.file}:${draft.line}`),
      ...routes.flatMap((draft) =>
        draft.module ? [`${draft.module}#${draft.code}`] : [],
      ),
    ]);
    type Found = {
      name: string;
      path: string;
      /** The path under features/, without `.tsx`, by folder. */
      parts: string[];
      declaration: Node;
      where: { file: string; line: number };
    };
    const byName = new Map<string, Found[]>();
    const found: Found[] = [];
    for (const path of this.appFiles().sort()) {
      if (!path.startsWith(featuresDir) || !path.endsWith(".tsx")) continue;
      if (path.startsWith(`${featuresDir}design/`)) continue;
      const parts = path.slice(featuresDir.length, -4).split("/");
      for (const [name, declaration] of exportedComponents(this.file(path))) {
        const where = this.where(declaration);
        if (
          taken.has(`${where.file}:${where.line}`) ||
          taken.has(`${where.file}#${name}`)
        )
          continue;
        const item = { name, path, parts, declaration, where };
        found.push(item);
        byName.set(name, [...(byName.get(name) ?? []), item]);
      }
    }
    // The fewest leading folders that tell a name's files apart.
    const qualified = (item: Found) => {
      const same = byName.get(item.name) ?? [];
      for (let depth = 0; depth < item.parts.length; depth++) {
        const prefix = item.parts.slice(0, depth).join(".");
        const alike = same.filter(
          (other) => other.parts.slice(0, depth).join(".") === prefix,
        );
        if (alike.length === 1)
          return prefix ? `${prefix}.${item.name}` : item.name;
      }
      return `${item.parts.join(".")}.${item.name}`;
    };
    const uses = this.importCounts("named");
    const ids = new Map<string, string>();
    const records: DesignRecord[] = [];
    for (const item of found) {
      if (!this.workshopNames(item.path).has(item.name)) continue;
      const id = `feature:${qualified(item)}`;
      const key = `${item.path}#${item.name}`;
      ids.set(key, id);
      records.push({
        id,
        kind: "feature",
        name: item.name,
        code: item.name,
        group: folderName(item.parts[0] ?? ""),
        ...item.where,
        ...this.props(item.declaration),
        renders: [],
        uses: uses.get(key) ?? 0,
      });
    }
    // A route uses the feature components its own page modules import.
    for (const route of routes) {
      const modules = this.routeModules.get(route.id) ?? [];
      const used = new Set<string>();
      for (const module of modules)
        for (const key of this.imports(module).named) {
          const id = ids.get(key);
          if (id) used.add(id);
        }
      route.renders = [...used].sort().concat(route.renders ?? []);
    }
    return records.sort(
      (a, b) =>
        a.group.localeCompare(b.group) ||
        b.uses - a.uses ||
        a.name.localeCompare(b.name),
    );
  }

  /** The names a component file's workshop file draws: its default export's keys. */
  private workshopNames(path: string) {
    const names = new Set<string>();
    const workshop = path.replace(/\.tsx$/, ".workshop.tsx");
    if (!this.files.has(workshop)) return names;
    for (const statement of this.file(workshop).statements) {
      if (!isExportAssignment(statement) || statement.isExportEquals) continue;
      const value = strip(statement.expression);
      if (!isObjectLiteralExpression(value)) continue;
      for (const property of value.properties) {
        const name =
          isPropertyAssignment(property) ||
          isShorthandPropertyAssignment(property)
            ? nameText(property.name)
            : undefined;
        if (name) names.add(name);
      }
    }
    return names;
  }

  /* Module graph ----------------------------------------------------- */

  private resolveModule(from: string, specifier: string) {
    if (!specifier.startsWith(".")) return undefined;
    const base = resolve(dirname(from), specifier.replace(/\.js$/, ""));
    for (const candidate of [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      `${base}/index.ts`,
      `${base}/index.tsx`,
    ])
      if (this.files.has(candidate)) return candidate;
    return undefined;
  }

  /**
   * A file's static, non-type imports inside the web app (not workshop
   * files: they're the workshop's, not the product's), its UI kit names and
   * the names it imports from the app's own files.
   */
  private imports(path: string) {
    const cached = this.importCache.get(path);
    if (cached) return cached;
    const found: Imports = { files: [], ui: [], named: [] };
    this.importCache.set(path, found);
    const file = this.project.program.getSourceFile(path);
    if (!file) return found;
    for (const statement of file.statements) {
      if (isImportDeclaration(statement)) {
        const clause = statement.importClause;
        if (clause?.phaseModifier === SyntaxKind.TypeKeyword) continue;
        const specifier = stringOf(statement.moduleSpecifier);
        if (!specifier) continue;
        if (specifier === "@repo/ui") {
          const bindings = clause?.namedBindings;
          if (bindings && isNamedImports(bindings))
            for (const element of bindings.elements)
              if (!element.isTypeOnly)
                found.ui.push(
                  nameText(element.propertyName) ?? element.name.text,
                );
          continue;
        }
        const target = this.resolveModule(path, specifier);
        if (!target?.startsWith(`${this.webSrc}/`)) continue;
        if (/\.workshop\.tsx?$/.test(target)) continue;
        found.files.push(target);
        const bindings = clause?.namedBindings;
        if (bindings && isNamedImports(bindings))
          for (const element of bindings.elements)
            if (!element.isTypeOnly)
              found.named.push(
                `${target}#${nameText(element.propertyName) ?? element.name.text}`,
              );
      } else if (isExportDeclaration(statement) && !statement.isTypeOnly) {
        const specifier = stringOf(statement.moduleSpecifier);
        const target = specifier && this.resolveModule(path, specifier);
        if (target?.startsWith(`${this.webSrc}/`)) found.files.push(target);
      }
    }
    return found;
  }

  /** The UI kit components a set of modules renders, following static imports. */
  private uiClosure(start: string[]) {
    const seen = new Set<string>();
    const ui = new Set<string>();
    const queue = [...start];
    while (queue.length) {
      const next = queue.pop();
      if (!next || seen.has(next)) continue;
      seen.add(next);
      const found = this.imports(next);
      for (const name of found.ui) ui.add(name);
      queue.push(...found.files);
    }
    return ui;
  }

  /* App routes ------------------------------------------------------- */

  /** Every route of the TanStack Router tree in apps/web/src/app/router.tsx. */
  routes(): Draft[] {
    const file = this.file(this.routerFile);
    type Raw = {
      variable: string;
      call: CallExpression;
      root: boolean;
      options: Map<string, Expression>;
      values?: { parameter: string; values: Value[] };
    };
    const raws: Raw[] = [];
    walk(file, (node) => {
      if (!isCallExpression(node)) return;
      const callee = nameText(strip(node.expression));
      if (callee !== "createRoute" && callee !== "createRootRoute") return;
      const owner = this.owner(node);
      if (!owner) return;
      const first = node.arguments[0];
      const options = new Map<string, Expression>();
      if (first) this.options(strip(first), options, file, 0);
      raws.push({
        variable: owner.variable,
        call: node,
        root: callee === "createRootRoute",
        options,
        values: owner.values,
      });
    });

    type Route = {
      variable: string;
      id: string;
      fullPath: string;
      raw: Raw;
      value?: Value;
    };
    const resolved = new Map<Raw, Route[]>();
    const resolveRaw = (raw: Raw, stack: Set<Raw>): Route[] => {
      const done = resolved.get(raw);
      if (done) return done;
      if (raw.root) {
        const routes = [
          { variable: raw.variable, id: "__root__", fullPath: "", raw },
        ];
        resolved.set(raw, routes);
        return routes;
      }
      if (stack.has(raw)) return [];
      stack.add(raw);
      const parentName = this.parentName(raw.options.get("getParentRoute"));
      const parentRaw = raws.find((other) => other.variable === parentName);
      const parent = parentRaw ? resolveRaw(parentRaw, stack)[0] : undefined;
      const base = parent?.fullPath ?? "";
      const pathNode = raw.options.get("path");
      const idNode = stringOf(raw.options.get("id"));
      // A `.map` whose addresses can't all be read stays one route, with
      // `{tool.slug}` where the value goes.
      const listed = raw.values?.values ?? [];
      const readable =
        pathNode !== undefined &&
        listed.length > 0 &&
        listed.every(
          (value) =>
            this.pathText(pathNode, raw.values?.parameter, value) !== undefined,
        );
      const values: (Value | undefined)[] = readable ? listed : [undefined];
      const routes = values.map((value): Route => {
        if (!pathNode) {
          const id = idNode ?? raw.variable;
          return {
            variable: raw.variable,
            id: `(${id})`,
            fullPath: base,
            raw,
            value,
          };
        }
        const own =
          this.pathText(pathNode, raw.values?.parameter, value) ??
          this.pathText(pathNode) ??
          "";
        const trimmed = own.replace(/^\/+|\/+$/g, "");
        const fullPath = trimmed ? `${base}/${trimmed}` : `${base}/`;
        return {
          variable: raw.variable,
          id: fullPath,
          fullPath,
          raw,
          value,
        };
      });
      resolved.set(raw, routes);
      return routes;
    };
    for (const raw of raws) resolveRaw(raw, new Set());

    const drafts: Draft[] = [];
    const taken = new Set<string>();
    for (const raw of raws) {
      const routes = resolved.get(raw) ?? [];
      const component = raw.options.get("component");
      const found = component
        ? this.componentModules(component, new Set())
        : { modules: [], ui: new Set<string>(), code: undefined };
      const renders = new Set(found.ui);
      for (const name of this.uiClosure(found.modules)) renders.add(name);
      const parentName = this.parentName(raw.options.get("getParentRoute"));
      const parentRaw = raws.find((other) => other.variable === parentName);
      const parent = parentRaw && resolved.get(parentRaw)?.[0];
      for (const route of routes) {
        let id = `route:${route.id}`;
        for (let n = 2; taken.has(id); n++) id = `route:${route.id}#${n}`;
        taken.add(id);
        const params = [...route.fullPath.matchAll(/\$([A-Za-z0-9_]*)/g)].map(
          (match): DesignProp => ({
            name: match[1] || "splat",
            type: "path param",
            optional: false,
          }),
        );
        const module = found.modules[0];
        this.routeModules.set(id, found.modules);
        drafts.push({
          id,
          kind: "route",
          name: raw.root ? "Root" : route.fullPath || route.id,
          code: found.code ?? route.variable,
          group: this.routeGroup(route.fullPath, raw, raws),
          ...this.where(raw.call),
          props: params,
          moreProps: 0,
          path: raw.root ? "/" : route.fullPath || undefined,
          ...(parent ? { parent: `route:${parent.id}` } : {}),
          ...(module ? { module: this.rel(module) } : {}),
          renders: [...renders]
            .filter((name) => this.uiNames.size === 0 || this.uiNames.has(name))
            .sort()
            .map((name) => `ui:${name}`),
        });
      }
    }
    this.routeLinks(drafts);
    return drafts;
  }

  /**
   * Fills in each route's `links` (PRD 107, part C): the routes its own page
   * modules link to by a literal address, `<Link to="/admin/pages">` or
   * `navigate({ to: "/account" })`. An address with a layout and an index
   * (`/admin`) is the index: what the link opens.
   */
  private routeLinks(drafts: Draft[]) {
    const byPath = new Map<string, string>();
    for (const draft of drafts)
      if (
        draft.path &&
        draft.id !== "route:__root__" &&
        !byPath.has(draft.path)
      )
        byPath.set(draft.path, draft.id);
    for (const draft of drafts) {
      const links = new Set<string>();
      for (const module of this.routeModules.get(draft.id) ?? [])
        for (const to of this.linkTargets(module)) {
          const id =
            (to.endsWith("/") ? undefined : byPath.get(`${to}/`)) ??
            byPath.get(to);
          if (id && id !== draft.id) links.add(id);
        }
      if (links.size) draft.links = [...links].sort().slice(0, linkLimit);
    }
  }

  /** The literal addresses a module's links and navigations go to. */
  private linkTargets(path: string) {
    const cached = this.linkCache.get(path);
    if (cached) return cached;
    const found = new Set<string>();
    this.linkCache.set(path, found);
    const file = this.project.program.getSourceFile(path);
    if (!file) return found;
    const add = (node: Node | undefined) => {
      const value =
        node && isJsxExpression(node)
          ? stringOf(node.expression && strip(node.expression))
          : node && stringOf(node as Expression);
      if (value?.startsWith("/")) found.add(value);
    };
    walk(file, (node) => {
      if (isJsxAttribute(node) && nameText(node.name) === "to")
        add(node.initializer);
      else if (isPropertyAssignment(node) && nameText(node.name) === "to")
        add(strip(node.initializer));
    });
    return found;
  }

  private routeGroup(
    path: string,
    raw: { options: Map<string, Expression>; variable: string },
    raws: { variable: string; options: Map<string, Expression> }[],
  ) {
    if (path.startsWith("/admin")) return "Admin";
    let current: typeof raw | undefined = raw;
    for (let depth = 0; current && depth < 10; depth++) {
      const id = stringOf(current.options.get("id"));
      if (id === "protected") return "Signed in";
      if (id === "public") return "Sign-in";
      const parentName = this.parentName(current.options.get("getParentRoute"));
      current = raws.find((other) => other.variable === parentName);
    }
    return raw.variable === "root" ? "Root" : "Site and public";
  }

  /** The variable a route is assigned to, and the values a `.map` makes it for. */
  private owner(call: CallExpression) {
    let values: { parameter: string; values: Value[] } | undefined;
    let node: Node = call;
    for (let depth = 0; depth < 8 && node.parent; depth++) {
      const parent: Node = node.parent;
      if (isVariableDeclaration(parent)) {
        const variable = nameText(parent.name);
        return variable ? { variable, values } : undefined;
      }
      if (
        isArrowFunction(parent) &&
        isCallExpression(parent.parent) &&
        isPropertyAccessExpression(parent.parent.expression) &&
        nameText(parent.parent.expression.name) === "map"
      ) {
        const parameter = nameText(parent.parameters[0]?.name);
        const list = this.listOf(strip(parent.parent.expression.expression));
        if (parameter && list) values = { parameter, values: list };
      }
      node = parent;
    }
    return undefined;
  }

  /** `["a", "b"] as const`, or a variable holding a list of strings or objects. */
  private listOf(node: Expression): Value[] | undefined {
    let list: ArrayLiteralExpression | undefined;
    if (isArrayLiteralExpression(node)) list = node;
    else if (isIdentifier(node)) {
      const declaration = this.declarationAt(node);
      if (
        declaration &&
        isVariableDeclaration(declaration) &&
        declaration.initializer
      ) {
        const value = strip(declaration.initializer);
        if (isArrayLiteralExpression(value)) list = value;
      }
    }
    if (!list) return undefined;
    const values: Value[] = [];
    for (const element of list.elements) {
      const item = strip(element);
      const text = stringOf(item);
      if (text !== undefined) {
        values.push(text);
        continue;
      }
      const object = isIdentifier(item) ? this.objectOf(item) : undefined;
      if (!object) return undefined;
      values.push(object);
    }
    return values;
  }

  /** A variable's object literal (or the object passed to the call it holds), as strings. */
  private objectOf(node: Expression) {
    const declaration = this.declarationAt(node);
    if (
      !declaration ||
      !isVariableDeclaration(declaration) ||
      !declaration.initializer
    )
      return undefined;
    let value = strip(declaration.initializer);
    if (isCallExpression(value)) {
      const argument = value.arguments.find((item) =>
        isObjectLiteralExpression(strip(item)),
      );
      if (!argument) return undefined;
      value = strip(argument);
    }
    if (!isObjectLiteralExpression(value)) return undefined;
    const out: Record<string, string> = {};
    for (const property of value.properties)
      if (isPropertyAssignment(property)) {
        const key = nameText(property.name);
        const text = stringOf(strip(property.initializer));
        if (key && text !== undefined) out[key] = text;
      }
    return out;
  }

  /** A route's options, with `...shared` spreads from the same file merged in. */
  private options(
    node: Expression,
    into: Map<string, Expression>,
    file: SourceFile,
    depth: number,
  ) {
    if (!isObjectLiteralExpression(node) || depth > 3) return;
    for (const property of node.properties) {
      if (isSpreadAssignment(property)) {
        const name = nameText(strip(property.expression));
        const shared: VariableDeclaration | undefined =
          name === undefined ? undefined : variable(file, name);
        if (shared?.initializer)
          this.options(strip(shared.initializer), into, file, depth + 1);
      } else if (isPropertyAssignment(property)) {
        const key = nameText(property.name);
        if (key) into.set(key, strip(property.initializer));
      } else if (isShorthandPropertyAssignment(property)) {
        const key = nameText(property.name);
        if (key) into.set(key, property.name as Expression);
      }
    }
  }

  private parentName(node: Expression | undefined) {
    if (!node || !isArrowFunction(node)) return undefined;
    const body = node.body;
    return body && isIdentifier(body) ? body.text : undefined;
  }

  /**
   * A route's own path. With a `.map` value, the template filled in from it
   * (undefined when it can't be); without one, `{expression}` stands in.
   */
  private pathText(node: Expression, parameter?: string, value?: Value) {
    const literal = stringOf(node);
    if (literal !== undefined) return literal;
    if (!isTemplateExpression(node)) return `{${node.getText()}}`;
    let text = node.head.text;
    for (const span of node.templateSpans) {
      const expression = strip(span.expression);
      let part: string | undefined;
      if (value === undefined) part = `{${expression.getText()}}`;
      else if (isIdentifier(expression) && expression.text === parameter)
        part = typeof value === "string" ? value : undefined;
      else if (
        isPropertyAccessExpression(expression) &&
        nameText(expression.expression) === parameter &&
        typeof value === "object"
      )
        part = value[nameText(expression.name) ?? ""];
      if (part === undefined) return undefined;
      text += part + span.literal.text;
    }
    return text;
  }

  /**
   * The modules a route's component comes from (a lazy `import()`, an import,
   * or the JSX of an inline component), and UI kit components it uses
   * directly. `code` names the component: for a wrapper such as
   * `<AdminGate><PageEditor /></AdminGate>`, the innermost one.
   */
  private componentModules(node: Expression, seen: Set<Node>): Found {
    const value = strip(node);
    const empty: Found = { modules: [], ui: new Set() };
    if (seen.has(value) || seen.size > 40) return empty;
    seen.add(value);
    if (isIdentifier(value)) {
      const found = this.identifierModules(value, seen);
      return { ...found, code: found.code ?? value.text };
    }
    if (isArrowFunction(value) || isFunctionExpression(value)) {
      const found = this.jsxModules(value.body ?? value, seen);
      const name = isFunctionExpression(value)
        ? nameText(value.name)
        : undefined;
      return { ...found, code: found.code ?? name };
    }
    if (isCallExpression(value)) {
      // lazyRouteComponent(() => import("…")), or a helper such as
      // landing("ConfirmPage") whose body does the import.
      let modules = this.dynamicImports(value);
      const callee = strip(value.expression);
      if (!modules.length && isIdentifier(callee)) {
        const helper = this.declarationAt(callee);
        if (helper?.getSourceFile().fileName === this.routerFile)
          modules = this.dynamicImports(helper);
      }
      const argument = value.arguments[0] && strip(value.arguments[0]);
      return {
        modules,
        ui: new Set(),
        code: stringOf(argument),
      };
    }
    return empty;
  }

  private identifierModules(
    value: Expression & { text: string },
    seen: Set<Node>,
  ): Found {
    const declaration = this.declarationAt(value);
    if (!declaration) return { modules: [], ui: new Set() };
    const file = declaration.getSourceFile().fileName;
    if (file.includes(`${sep}packages${sep}ui${sep}`))
      return { modules: [], ui: new Set([value.text]) };
    if (file !== this.routerFile)
      return {
        modules: file.startsWith(`${this.webSrc}/`) ? [file] : [],
        ui: new Set(),
      };
    if (isVariableDeclaration(declaration) && declaration.initializer) {
      const lazy = this.dynamicImports(declaration.initializer);
      if (lazy.length) return { modules: lazy, ui: new Set() };
      const found = this.componentModules(declaration.initializer, seen);
      return { modules: found.modules, ui: found.ui };
    }
    if (isFunctionDeclaration(declaration) && declaration.body) {
      const found = this.jsxModules(declaration.body, seen);
      return { modules: found.modules, ui: found.ui };
    }
    return { modules: [], ui: new Set() };
  }

  private jsxModules(body: Node, seen: Set<Node>): Found {
    const tags: { name: string; found: Found }[] = [];
    walk(body, (node) => {
      if (!isJsxOpeningElement(node) && !isJsxSelfClosingElement(node)) return;
      const tag = node.tagName;
      if (!isIdentifier(tag) || !/^[A-Z]/.test(tag.text)) return;
      tags.push({ name: tag.text, found: this.componentModules(tag, seen) });
    });
    const main =
      [...tags].reverse().find((tag) => tag.found.modules.length > 0) ??
      tags.at(-1);
    const ordered = main ? [main, ...tags.filter((tag) => tag !== main)] : tags;
    const ui = new Set<string>();
    for (const tag of tags) for (const name of tag.found.ui) ui.add(name);
    return {
      modules: ordered.flatMap((tag) => tag.found.modules),
      ui,
      code: main?.name,
    };
  }

  /** The files a node loads with `import("…")`. */
  private dynamicImports(node: Node) {
    const files: string[] = [];
    walk(node, (child) => {
      if (
        isCallExpression(child) &&
        child.expression.kind === SyntaxKind.ImportKeyword
      ) {
        const specifier = stringOf(
          child.arguments[0] && strip(child.arguments[0]),
        );
        const target =
          specifier && this.resolveModule(this.routerFile, specifier);
        if (target) files.push(target);
      }
    });
    return files;
  }
}

/** Writes the manifest to `file` in one step, so a reader never sees half of it. */
export function writeDesignManifest(
  file = defaultManifestFile,
  root = repoRoot,
) {
  const manifest = buildDesignManifest(root);
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(manifest)}\n`);
  renameSync(temporary, file);
  return manifest;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const at = process.argv.indexOf("--out");
  const file =
    at > 0 && process.argv[at + 1]
      ? resolve(process.argv[at + 1] as string)
      : defaultManifestFile;
  const started = performance.now();
  const manifest = writeDesignManifest(file);
  const counts = new Map<string, number>();
  for (const record of manifest.records)
    counts.set(record.kind, (counts.get(record.kind) ?? 0) + 1);
  const summary = [...counts]
    .map(([kind, count]) => `${count} ${kind}`)
    .join(", ");
  console.log(
    `Design manifest: ${summary} in ${Math.round(performance.now() - started)} ms → ${relative(process.cwd(), file)}`,
  );
}
