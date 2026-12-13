// props.mjs (board UiSite, D5): the props of every exported component of ui/src/components, read
// with the TypeScript compiler from the types and their comments, written to
// src/generated/props.json for the component pages. No dependency at runtime; the compiler's own
// API (TypeScript 7) does the reading.
//
//   node scripts/props.mjs            writes src/generated/props.json
//
// For each component: its doc comment, its own props (name, type, default, required, the comment
// that stands on the prop in the source) and what it takes on from an element of the DOM
// (`<button>` minus the attributes it leaves out). A prop without a comment keeps an empty
// description: the page invents nothing, and tests/props.test.ts counts the empty ones.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(import.meta.url), "..", "..");
const components = resolve(root, "../../ui/src/components");
const config = resolve(root, "scripts/props.tsconfig.json").replace(/\\/g, "/");
const out = resolve(root, "src/generated/props.json");

/** Long unions read better by their name; a short union of literals is spelled out. */
const MAX_SPELLED = 10;

/** Text of the source files of the kit, by lower-cased path (the compiler's paths are lower case). */
function sources() {
  const map = new Map();
  for (const name of readdirSync(components)) {
    if (!name.endsWith(".tsx") && !name.endsWith(".ts")) continue;
    const path = resolve(components, name);
    map.set(path.replace(/\\/g, "/").toLowerCase(), { name, text: readFileSync(path, "utf8") });
  }
  return map;
}

/** The written type of a prop in the source: `name?: Type;` in the interface that declares it. */
function annotation(text, prop) {
  const pattern = new RegExp(`^\\s*(?:readonly\\s+)?${prop}(\\??):\\s*([^;]+?);?\\s*$`, "gm");
  // In a union of prop sets (`{ onRemove?: undefined } | { onRemove: () => void }`) the member
  // that takes the prop says its type; the one that leaves it out says only `undefined`.
  for (const match of text.matchAll(pattern)) {
    const written = (match[2] ?? "")
      .replace(/\s*\|\s*undefined\b/g, "")
      .replace(/\s+/g, " ")
      .replace(/[,;]$/, "")
      .trim();
    if (written !== "undefined" && written !== "never") return written;
  }
  return null;
}

/** The defaults a component's signature gives its props: `{ size = "medium", … }`. */
export function defaultsOf(text, component) {
  const start = text.search(
    new RegExp(`^(?:export )?function ${component}\\s*(?:<[^>]*>)?\\s*\\(\\s*\\{`, "m"),
  );
  if (start < 0) return {};
  return parsePattern(text, start);
}

/** The text of a component's function, from its name to the next exported declaration. */
function bodyOf(text, component) {
  const start = text.search(new RegExp(`export function ${component}\\b`));
  if (start < 0) return "";
  const next = text.slice(start + 1).search(/^export /m);
  return next < 0 ? text.slice(start) : text.slice(start, start + 1 + next);
}

function parsePattern(text, start) {
  let depth = 0;
  let index = text.indexOf("{", text.indexOf("(", start));
  const begin = index + 1;
  for (; index < text.length; index += 1) {
    const char = text[index];
    if (char === "{" || char === "(" || char === "[") depth += 1;
    else if (char === "}" || char === ")" || char === "]") {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  const pattern = text.slice(begin, index);
  const defaults = {};
  // Split on commas at the top level of the pattern.
  let level = 0;
  let part = "";
  const parts = [];
  for (const char of pattern) {
    if ("{([".includes(char)) level += 1;
    if ("})]".includes(char)) level -= 1;
    if (char === "," && level === 0) {
      parts.push(part);
      part = "";
    } else part += char;
  }
  parts.push(part);
  const order = [];
  for (const raw of parts) {
    const entry = raw.replace(/\/\/.*$/gm, "").trim();
    if (entry === "" || entry.startsWith("...")) continue;
    const match = /^(\w+)(?:\s*:\s*\w+)?(?:\s*=\s*([\s\S]+))?$/.exec(entry);
    if (match === null) continue;
    order.push(match[1]);
    if (match[2] !== undefined) defaults[match[1]] = match[2].replace(/\s+/g, " ").trim();
  }
  return { defaults, order };
}

/** The DOM element a component passes the rest of its props to, and the attributes it omits. */
export function inheritedOf(text, propsName) {
  // `interface X extends … {` up to its brace, `type X = …;` up to its end.
  const block = new RegExp(
    `interface\\s+${propsName}\\b[^{]*\\{|type\\s+${propsName}\\b[^;]*;`,
  ).exec(text)?.[0];
  if (block === undefined) return null;
  const omit = /Omit<\s*(\w*)HTMLAttributes<HTML(\w+?)Element>\s*,\s*([^>]+)>/.exec(block);
  const plain = /(?:^|[^\w])(\w*)HTMLAttributes<HTML(\w+?)Element>/.exec(block);
  const found = omit ?? plain;
  if (found === null) return null;
  // React names the attribute set by the element (`ThHTMLAttributes`); the plain set by the
  // DOM interface (`HTMLAttributes<HTMLTableRowElement>`).
  const byAttributes = {
    Button: "button",
    Anchor: "a",
    Input: "input",
    Textarea: "textarea",
    Select: "select",
    Th: "th",
    Td: "td",
    Form: "form",
    Label: "label",
    Img: "img",
    Li: "li",
    Ol: "ol",
    Dialog: "dialog",
  };
  const byInterface = {
    Div: "div",
    Span: "span",
    Table: "table",
    TableRow: "tr",
    TableCell: "td",
    TableSection: "tbody",
    UList: "ul",
    OList: "ol",
    LI: "li",
    Heading: "h2",
    Paragraph: "p",
    Nav: "nav",
    Element: "div",
  };
  const prefix = found[1] ?? "";
  const element = found[2] ?? "";
  const tag =
    (prefix === "" ? undefined : byAttributes[prefix]) ??
    byInterface[element] ??
    element.toLowerCase();
  const omitted =
    omit === null ? [] : [...omit[3].matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? "");
  return { element: tag, omitted };
}

/** The written union of a type alias in the kit (`export type ButtonSize = "medium" | "small";`). */
function aliasText(files, name) {
  for (const { text } of files.values()) {
    const match = new RegExp(`^export type ${name}\\s*=\\s*([^;]+);`, "m").exec(text);
    if (match !== null) {
      return match[1]
        .replace(/\s+/g, " ")
        .replace(/^\|\s*/, "")
        .trim();
    }
  }
  return null;
}

/** Whether a written type is a short union of string or number literals. */
function literalUnion(text) {
  const parts = text.split("|").map((part) => part.trim());
  return parts.length <= MAX_SPELLED && parts.every((part) => /^("[^"]*"|-?\d+)$/.test(part));
}

function spell(checker, TypeFlags, type) {
  if (type.flags & TypeFlags.Union) {
    const parts = type.getTypes() ?? [];
    if (
      parts.length <= MAX_SPELLED &&
      parts.every((part) => part.flags & (TypeFlags.StringLiteral | TypeFlags.NumberLiteral))
    ) {
      return parts.map((part) => checker.typeToString(part)).join(" | ");
    }
  }
  return null;
}

export async function readProps() {
  const { API, SignatureKind, TypeFlags, SymbolFlags } = await import("typescript/unstable/sync");
  const api = new API({ cwd: root });
  try {
    const project = api.updateSnapshot({ openProjects: [config] }).getProject(config);
    if (project === undefined) throw new Error(`The compiler did not open ${config}`);
    const checker = project.checker;
    const files = sources();
    const result = {};
    for (const name of readdirSync(components).sort()) {
      if (!/^[A-Z]\w*\.tsx$/.test(name) || name.endsWith(".test.tsx")) continue;
      const path = resolve(components, name);
      const text = readFileSync(path, "utf8");
      const source = project.program.getSourceFile(path);
      if (source === undefined) throw new Error(`The compiler has no ${path}`);
      const module = checker.getSymbolAtLocation(source);
      const exported = new Map(
        checker.getExportsOfModule(module).map((symbol) => [symbol.name, symbol]),
      );
      const file = name.replace(/\.tsx$/, "");
      const entries = [];
      for (const match of text.matchAll(/^export function ([A-Z]\w*)/gm)) {
        const component = match[1];
        const symbol = exported.get(component);
        if (symbol === undefined) continue;
        const type = checker.getTypeOfSymbol(symbol);
        const signature =
          type === undefined ? undefined : checker.getSignaturesOfType(type, SignatureKind.Call)[0];
        const propsType =
          signature === undefined ? undefined : checker.getParameterType(signature, 0);
        const { defaults = {}, order = [] } = defaultsOf(text, component);
        // A prop handed on to a helper of the same file (`buttonClass({ variant, … })`) takes the
        // helper's default.
        const body = bodyOf(text, component);
        for (const helper of text.matchAll(/^(?:export )?function (\w+)\s*\(\s*\{/gm)) {
          if (helper[1] === component) continue;
          const called = new RegExp(`\\b${helper[1]}\\(\\{|<${helper[1]}[\\s>]`);
          if (!called.test(body)) continue;
          const helperDefaults = defaultsOf(text, helper[1]).defaults ?? {};
          for (const [prop, value] of Object.entries(helperDefaults)) {
            if (defaults[prop] === undefined && new RegExp(`\\b${prop}\\b`).test(body)) {
              defaults[prop] = value;
            }
          }
        }
        // The named props type after the destructured parameter: `}: TableProps) {`.
        const propsName = /^[\s\S]*?\}\s*:\s*(\w+)\s*\)/.exec(body)?.[1];
        const props = [];
        let children = false;
        let ref = false;
        if (propsType !== undefined) {
          for (const prop of checker.getPropertiesOfType(propsType)) {
            const declaration = prop.declarations[0];
            const own = declaration !== undefined && !declaration.path.includes("/node_modules/");
            if (prop.name === "children") children = true;
            if (prop.name === "ref") {
              ref = true;
              continue;
            }
            if (!own && defaults[prop.name] === undefined) continue;
            const doc = prop.getDocumentationComment(checker).trim();
            if (prop.name === "children" && doc === "") continue;
            const rawType = checker.getTypeOfSymbol(prop);
            // `unknown` and `any` stay as they are: without null and undefined they read `{}`.
            const propType =
              rawType.flags & (TypeFlags.Unknown | TypeFlags.Any)
                ? rawType
                : checker.getNonNullableType(rawType);
            const declText = own ? (files.get(declaration.path.toLowerCase())?.text ?? text) : text;
            const written = annotation(declText, prop.name) ?? annotation(text, prop.name);
            const alias = propType?.getAliasSymbol?.();
            // The type as written; a named short union of literals spelled out in its written order.
            const named =
              written !== null && /^\w+$/.test(written) ? aliasText(files, written) : null;
            let typeText =
              (named !== null && literalUnion(named) ? named : null) ??
              (written !== null && !/^\w+$/.test(written) ? written : null) ??
              spell(checker, TypeFlags, propType) ??
              written ??
              checker.typeToString(propType);
            let description = doc;
            if (description === "" && alias !== undefined) {
              // The comment on the type the prop names ("The look of a button") stands in.
              const aliasDoc = alias.getDocumentationComment(checker).trim();
              description =
                aliasDoc
                  .split(/\n/)[0]
                  ?.replace(/\s*\([^)]*\)\s*:?\s*$/, ".")
                  .replace(/:$/, ".") ?? "";
            }
            if (typeText.length > 160) typeText = written ?? typeText;
            props.push({
              name: prop.name,
              type: typeText,
              required:
                (prop.flags & SymbolFlags.Optional) === 0 && defaults[prop.name] === undefined,
              default: defaults[prop.name] ?? null,
              description,
              inherited: !own,
            });
          }
        }
        const rank = (prop) => {
          const at = order.indexOf(prop.name);
          return at < 0 ? order.length + props.indexOf(prop) : at;
        };
        props.sort((a, b) => rank(a) - rank(b));
        entries.push({
          name: component,
          description: symbol.getDocumentationComment(checker).trim(),
          props,
          children,
          ref,
          inherits: propsName === undefined ? null : inheritedOf(text, propsName),
        });
      }
      result[file] = entries;
    }
    return result;
  } finally {
    api.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const props = await readProps();
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(props, null, 2)}\n`);
  const count = Object.values(props).reduce((sum, list) => sum + list.length, 0);
  console.log(`Props of ${count} components written to ${out}`);
}
