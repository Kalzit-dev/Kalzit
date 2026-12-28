import { RELEASES } from "virtual:kalzit-release-notes";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { fetchOwnFile } from "../../../api/client";
import { Badge } from "../../../components/Badge";
import { Button } from "../../../components/Button";
import { Disclosure } from "../../../components/Disclosure";
import { Hint } from "../../../components/Hint";
import { Notice } from "../../../components/Notice";
import { Skeleton } from "../../../components/Skeleton";
import type { Block, Inline } from "../../../handbook/markdown";
import { HandbookLink, type HandbookSlug } from "../../../help/handbook";
import { type MessageKey, useI18n } from "../../../i18n/i18n";
import { readHandbookHref } from "./link";
import type { ReleaseNotes as Notes, ReleaseSectionKind } from "./parse";
import "../settings.css";

/**
 * The notes are drawn by the small renderer below, not by the handbook's `Blocks`
 * (src/handbook/Article.tsx): that one resolves links through src/handbook/content.ts, which
 * holds the handbook's whole page index (about 14.5 kB gzip), and it brings handbook.css (3.4 kB
 * gzip), the copy button with clipboard and toasts, and the organization hooks of its app links.
 * The notes need none of it: the build already made every link a handbook link or text, and they
 * have no section anchors, callouts, pictures or code headers.
 */

type Release = (typeof RELEASES)[number];

/** A version's notes, a file of the bundle. */
export async function loadReleaseNotes(release: Release): Promise<Notes> {
  const file = await fetchOwnFile(release.url);
  if (file === null) throw new Error(`release notes ${release.version}: not in the bundle`);
  return JSON.parse(await file.text()) as Notes;
}

let currentNotes: Notes | undefined;

/**
 * Fetches this version's notes ahead, so they are drawn with the page. A failure is left to
 * `NotesBody`, which asks again and says so.
 */
export async function preloadCurrentNotes(): Promise<void> {
  const [current] = RELEASES;
  if (current === undefined || currentNotes !== undefined) return;
  currentNotes = await loadReleaseNotes(current).catch(() => undefined);
}

const SECTION_TITLE: Record<ReleaseSectionKind, MessageKey> = {
  improved: "handbook.releaseNotes.improved",
  fixed: "handbook.releaseNotes.fixed",
};

/** How many earlier versions show before "Ältere Versionen zeigen" (board About088, D4). */
export const EARLIER_SHOWN = 5;

/** The points of a section: the items of its lists at the top level, else its blocks (D4). */
export function countItems(blocks: readonly Block[]): number {
  const items = blocks.reduce(
    (sum, block) => sum + (block.type === "list" ? block.items.length : 0),
    0,
  );
  return items > 0 ? items : blocks.length;
}

/**
 * The release notes on the About page (board About088, frame 5): this version's lead open with
 * "Verbessert" and "Behoben" folded under their count, the five earlier versions before it as
 * closed lines, the rest behind "Ältere Versionen zeigen". The notes are part of the bundle
 * (./plugin.ts), so they show without the internet; each version's notes are a file of their own,
 * fetched when they are first shown. They are written in English and shown as written; the frame
 * around them is translated.
 */
export default function ReleaseNotes() {
  const { language, t } = useI18n();
  const id = useId();
  const [all, setAll] = useState(false);
  const [current, ...earlier] = RELEASES;
  const shown = all ? earlier : earlier.slice(0, EARLIER_SHOWN);
  return (
    <div className="about-notes">
      {current === undefined ? null : (
        <section className="about-notes__current" aria-labelledby={id}>
          <h3 id={id} className="about-notes__title">
            {t("handbook.releaseNotes.version", { version: current.version })}{" "}
            <Badge tone="quiet">{t("handbook.releaseNotes.thisVersion")}</Badge>
          </h3>
          <NotesBody release={current} />
        </section>
      )}
      {earlier.length === 0 ? null : (
        <section className="about-notes__earlier" aria-labelledby={`${id}-earlier`}>
          <h3 id={`${id}-earlier`} className="about-notes__title">
            {t("handbook.releaseNotes.earlier")}
          </h3>
          <ul className="about-notes__list">
            {shown.map((release) => (
              <li key={release.version}>
                <EarlierVersion release={release} />
              </li>
            ))}
          </ul>
          {shown.length < earlier.length ? (
            <div>
              <Button size="small" variant="ghost" onClick={() => setAll(true)}>
                {t("handbook.releaseNotes.older")}
              </Button>
            </div>
          ) : null}
        </section>
      )}
      <Hint>
        {t(language === "en" ? "handbook.releaseNotes.offline" : "handbook.releaseNotes.english")}
      </Hint>
    </div>
  );
}

/** An earlier version: closed, its notes fetched the first time it is opened. */
function EarlierVersion({ release }: { release: Release }) {
  const { t } = useI18n();
  const [opened, setOpened] = useState(false);
  return (
    <Disclosure
      className="about-notes__fold"
      summary={t("handbook.releaseNotes.version", { version: release.version })}
      onToggle={(open) => {
        if (open) setOpened(true);
      }}
    >
      {opened ? <NotesBody release={release} /> : null}
    </Disclosure>
  );
}

function NotesBody({ release }: { release: Release }) {
  const { t } = useI18n();
  const notes = useQuery({
    queryKey: ["release-notes", release.version],
    queryFn: () => loadReleaseNotes(release),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    retry: false,
    initialData: release.version === RELEASES[0]?.version ? currentNotes : undefined,
  });
  if (notes.isError) {
    return (
      <Notice
        className="about-notes__failed"
        role="alert"
        actions={
          <Button size="small" onClick={() => void notes.refetch()}>
            {t("common.retry")}
          </Button>
        }
      >
        {t("handbook.releaseNotes.failed", { version: release.version })}
      </Notice>
    );
  }
  if (notes.data === undefined) {
    return (
      <div className="about-notes__body" aria-busy="true">
        <Skeleton lines={8} />
      </div>
    );
  }
  const { lead, sections } = notes.data;
  return (
    <div className="about-notes__body">
      <div className="about-notes__text" lang="en">
        <Blocks blocks={lead} />
      </div>
      {sections.map((section) => {
        const count = countItems(section.blocks);
        return (
          <Disclosure
            key={section.kind}
            className="about-notes__fold"
            summary={
              <>
                {t(SECTION_TITLE[section.kind])}{" "}
                <Badge tone="quiet">
                  {t(
                    count === 1 ? "handbook.releaseNotes.itemsOne" : "handbook.releaseNotes.items",
                    {
                      count,
                    },
                  )}
                </Badge>
              </>
            }
          >
            <div className="about-notes__text about-notes__section" lang="en">
              <Blocks blocks={section.blocks} />
            </div>
          </Disclosure>
        );
      })}
    </div>
  );
}

function Blocks({ blocks }: { blocks: readonly Block[] }) {
  return blocks.map((block, index) => {
    const key = `${block.type}-${index}`;
    switch (block.type) {
      case "heading":
        return (
          <p key={key} className="about-notes__subheading">
            <InlineNodes nodes={block.content} />
          </p>
        );
      case "paragraph":
        return (
          <p key={key}>
            <InlineNodes nodes={block.content} />
          </p>
        );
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
      case "code":
        return (
          <pre key={key}>
            <code>{block.text}</code>
          </pre>
        );
      case "table":
        // Release notes have no tables; one would read as its rows, one line each.
        return block.rows.map((row, r) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows keep their order
          <p key={`${key}-${r}`}>
            {row.map((cell, c) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: cells keep their order
              <span key={c}>
                {c === 0 ? null : " | "}
                <InlineNodes nodes={cell} />
              </span>
            ))}
          </p>
        ));
      default:
        return null;
    }
  });
}

/** A list item: its text alone when it is one paragraph, else its blocks. */
function Item({ blocks }: { blocks: readonly Block[] }) {
  const [first] = blocks;
  if (blocks.length === 1 && first?.type === "paragraph") {
    return <InlineNodes nodes={first.content} />;
  }
  return <Blocks blocks={blocks} />;
}

function InlineNodes({ nodes }: { nodes: readonly Inline[] }) {
  return nodes.map((node, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: inline parts keep their order
    <InlineNode key={index} node={node} />
  ));
}

function InlineNode({ node }: { node: Inline }) {
  switch (node.type) {
    case "text":
      return node.text;
    case "code":
      return <code>{node.text}</code>;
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
      const label = <InlineNodes nodes={node.children} />;
      // The build keeps only links into the handbook; anything else reads as its text.
      const target = readHandbookHref(node.href);
      if (target === null) return label;
      return (
        <HandbookLink target={{ page: target.page as HandbookSlug, section: target.section }}>
          {label}
        </HandbookLink>
      );
    }
    case "image":
      return node.alt;
  }
}
