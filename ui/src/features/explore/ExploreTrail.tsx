import { createContext, type ReactNode, use, useLayoutEffect, useState } from "react";
import { Breadcrumbs, type Crumb, folderTrail } from "../../components/Breadcrumbs";
import { Page } from "../../components/Page";
import { Tag } from "../../components/Tag";
import { useI18n } from "../../i18n/i18n";
import type { Analysis } from "../analyses/api";
import { savedAgoText } from "../analyses/ExploreSaved";
import type { Folder } from "../dashboards/api";

/*
 * The frame of the new Explore page (board Explore091, frames 2 and 11; switch explore_091): the
 * trail in the top bar names what is open, so the page has no visible heading of its own.
 */

/** What Explore has open, for the trail and the page's name. */
interface Place {
  /** The saved analysis; `null` while the query has no name yet. */
  analysis: Analysis | null;
  folders: readonly Folder[];
  /** The editor differs from the saved version. */
  dirty: boolean;
  meId: string;
}

const PublishContext = createContext<(place: Place | null) => void>(() => undefined);

/** Tells the frame around it what is open; nothing while the asked for analysis still loads. */
export function ExplorePlace({
  analysis,
  folders,
  dirty,
  meId,
}: Omit<Place, "analysis"> & { analysis: Analysis | null | undefined }) {
  const publish = use(PublishContext);
  // Before the first paint, so the trail never shows the page without its name first.
  useLayoutEffect(() => {
    publish(analysis === undefined ? null : { analysis, folders, dirty, meId });
    return () => publish(null);
  }, [publish, analysis, folders, dirty, meId]);
  return null;
}

function useCrumbs(place: Place | null): Crumb[] {
  const { t, language } = useI18n();
  const label = t("explore.title");
  if (place === null) return [{ label }];
  const { analysis, folders, dirty, meId } = place;
  if (analysis === null) return [{ label }, { label: t("analyses.explore.untitled") }];
  const savedAgo = savedAgoText(t, language, analysis, meId);
  return [
    { label, link: { to: "/explore", search: {} } },
    // The folders are cut first; the way to the list and the title stay.
    { label: t("analyses.nav"), link: { to: "/explore/saved", search: {} }, keep: true },
    ...folderTrail(folders, analysis.folderId).map((folder) => ({
      label: folder.name,
      link: { to: "/explore/saved", search: { folder: folder.id } } as const,
    })),
    {
      label: analysis.title,
      mark: dirty ? (
        <Tag title={`${t("analyses.explore.changedHint")} · ${savedAgo}`}>
          {t("analyses.explore.changed")}
        </Tag>
      ) : undefined,
    },
  ];
}

/** The page with its trail; `ExplorePlace` inside says what is open. */
export function ExploreFrame({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [place, setPlace] = useState<Place | null>(null);
  const crumbs = useCrumbs(place);
  return (
    <PublishContext value={setPlace}>
      <Page title={place?.analysis?.title ?? t("explore.title")} titleHidden width="full">
        <Breadcrumbs crumbs={crumbs} />
        {children}
      </Page>
    </PublishContext>
  );
}
