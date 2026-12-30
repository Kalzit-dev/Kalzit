import type { ReactNode } from "react";
import { STACK_ROLES } from "../components/stackTable";
import { useScrollStop } from "../components/useScrollStop";
import type { Block, Inline } from "../handbook/markdown";
import { parseBlocks, plainText } from "../handbook/markdown";
import { useI18n } from "../i18n/i18n";
import { codeParts } from "../lib/codeBreaks";
import { safeHref } from "../panels/text/markdown";

/**
 * A guide page for the help route, drawn from the handbook's Markdown tree
 * (src/handbook/markdown.ts) as React elements, never as an HTML string. The tree keeps what a
 * list item holds after its first line (indented paragraphs, commands, nested lists and code), so
 * the steps of a page stay in their list. Links are kept only for web, mail and same-site
 * addresses; pictures are left out, their files are not shipped.
 */
export function GuideBlocks({ source }: { source: string }): ReactNode {
  return <Blocks blocks={parseBlocks(source)} />;
}

function InlineNodes({ nodes }: { nodes: readonly Inline[] }): ReactNode {
  // biome-ignore lint/suspicious/noArrayIndexKey: inline parts keep their order
  return nodes.map((node, index) => <InlineNode key={index} node={node} />);
}

function InlineNode({ node }: { node: Inline }): ReactNode {
  switch (node.type) {
    case "text":
      return node.text;
    case "code":
      return <code>{codeParts(node.text)}</code>;
    case "strong":
      return (
        <strong>
          <InlineNodes nodes={node.children} />
        </strong>
      );
    case "em":
      return (
        <em>
          <InlineNodes nodes={node.children} />
        </em>
      );
    case "link": {
      const href = safeHref(node.href);
      return href === null ? (
        <InlineNodes nodes={node.children} />
      ) : (
        <a href={href} rel="noopener noreferrer">
          <InlineNodes nodes={node.children} />
        </a>
      );
    }
    case "image":
      return null;
  }
}

/** A list item: its text alone when it is one paragraph, else its blocks. */
function Item({ blocks }: { blocks: readonly Block[] }): ReactNode {
  const [first] = blocks;
  if (blocks.length === 1 && first?.type === "paragraph") {
    return <InlineNodes nodes={first.content} />;
  }
  return <Blocks blocks={blocks} />;
}

/** A command or a file's text: long lines scroll inside the block, for the keyboard too. */
function CodeBlock({ text }: { text: string }) {
  const { t } = useI18n();
  const { ref, stop } = useScrollStop({
    text: true,
    name: { label: t("access.help.code") },
    sideways: true,
  });
  return (
    <pre ref={ref} {...stop}>
      <code>{text}</code>
    </pre>
  );
}

/**
 * A table wider than its place scrolls on its own, for the keyboard too. The roles are spelled
 * out: on a phone a two-column table stacks (its display changes), and some browsers then drop
 * the implicit table semantics (stackTable.ts).
 */
function GuideTable({ head, children }: { head: readonly string[]; children: ReactNode }) {
  const { t } = useI18n();
  const { ref, stop } = useScrollStop({ sideways: true });
  return (
    <table
      ref={ref}
      aria-label={t("access.help.table", { columns: head.join(", ") })}
      {...stop}
      {...STACK_ROLES.table}
    >
      {children}
    </table>
  );
}

function Blocks({ blocks }: { blocks: readonly Block[] }): ReactNode {
  return blocks.map((block, index) => {
    const key = `${block.type}-${index}`;
    switch (block.type) {
      case "heading": {
        const Tag = `h${Math.min(6, block.level)}` as "h2";
        return (
          <Tag key={key} id={block.id}>
            <InlineNodes nodes={block.content} />
          </Tag>
        );
      }
      case "paragraph":
        return (
          <p key={key}>
            <InlineNodes nodes={block.content} />
          </p>
        );
      case "code":
        return <CodeBlock key={key} text={block.text} />;
      case "list": {
        const items = block.items.map((item, n) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: list items keep their order
          <li key={n}>
            <Item blocks={item} />
          </li>
        ));
        return block.ordered ? (
          <ol key={key} start={block.start === 1 ? undefined : block.start}>
            {items}
          </ol>
        ) : (
          <ul key={key}>{items}</ul>
        );
      }
      case "quote":
        return (
          <blockquote key={key}>
            <Blocks blocks={block.children} />
          </blockquote>
        );
      case "table":
        return (
          <GuideTable key={key} head={block.head.map((cell) => plainText(cell))}>
            <thead {...STACK_ROLES.rowgroup}>
              <tr {...STACK_ROLES.row}>
                {block.head.map((cell, n) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns keep their order
                  <th key={n} scope="col" {...STACK_ROLES.columnheader}>
                    <InlineNodes nodes={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody {...STACK_ROLES.rowgroup}>
              {block.rows.map((row, r) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows keep their order
                <tr key={r} {...STACK_ROLES.row}>
                  {block.head.map((_, c) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: columns keep their order
                    <td key={c} {...STACK_ROLES.cell}>
                      <InlineNodes nodes={row[c] ?? []} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </GuideTable>
        );
      case "rule":
        return <hr key={key} />;
    }
    // Pictures: their files are not shipped.
    return null;
  });
}
