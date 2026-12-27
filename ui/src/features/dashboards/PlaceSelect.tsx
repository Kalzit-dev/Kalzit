import { Select } from "../../components/Select";
import { useI18n } from "../../i18n/i18n";
import type { DashboardCounts, Folder } from "./api";
import { buildTree, descendantIds, type FolderNode } from "./FolderTree";
import type { DashboardsSearch } from "./routes";

/** The pages the side column links to, reached from the same select on a phone. */
const PAGES = {
  playlists: "/dashboards/playlists",
  library: "/dashboards/library",
  trash: "/dashboards/trash",
} as const;

type PageTo = (typeof PAGES)[keyof typeof PAGES];

const FOLDER = "folder:";
const PAGE = "page:";

/**
 * The dashboards page's side column as one select, for a phone (phone audit D5): the views, every
 * folder with the folders above it in its name, then playlists, library panels and the trash. The
 * open list shows the same numbers as the side column, and a folder's team and restriction.
 */
export function PlaceSelect({
  folders,
  folderId,
  view,
  counts,
  activeTeam,
  mayOpenTrash,
  onFolder,
  onView,
  onPage,
}: {
  folders: readonly Folder[];
  folderId: string | undefined;
  view: DashboardsSearch["view"];
  counts: DashboardCounts | undefined;
  /** The active team of the team context: its spaces come first, as in the tree. */
  activeTeam: string | undefined;
  mayOpenTrash: boolean;
  /** Opens a folder; `undefined` stands for all dashboards. */
  onFolder: (id: string | undefined) => void;
  onView: (view: NonNullable<DashboardsSearch["view"]>) => void;
  onPage: (to: PageTo) => void;
}) {
  const { t } = useI18n();

  const entries: { id: string; label: string; detail: string }[] = [];
  const walk = (nodes: readonly FolderNode[], above: string, inherited: boolean) => {
    for (const { folder, children } of nodes) {
      const label = above === "" ? folder.name : `${above} / ${folder.name}`;
      const restricted = folder.restricted || inherited;
      let count: number | undefined;
      if (counts !== undefined) {
        count = 0;
        for (const inner of descendantIds(folders, folder.id)) {
          count += counts.folders.get(inner) ?? 0;
        }
      }
      entries.push({
        id: folder.id,
        label,
        detail: [
          restricted ? t("dashboards.folders.restricted") : "",
          folder.ownerTeam === null || folder.ownerTeam.name === folder.name
            ? ""
            : folder.ownerTeam.name,
          count === undefined ? "" : String(count),
        ]
          .filter((part) => part !== "")
          .join(" · "),
      });
      walk(children, label, restricted);
    }
  };
  walk(buildTree(folders, activeTeam), "", false);

  function choose(value: string) {
    if (value.startsWith(FOLDER)) {
      onFolder(value.slice(FOLDER.length));
    } else if (value.startsWith(PAGE)) {
      onPage(PAGES[value.slice(PAGE.length) as keyof typeof PAGES]);
    } else if (value === "starred" || value === "recent") {
      onView(value);
    } else {
      onFolder(undefined);
    }
  }

  return (
    <div className="dashboards-place">
      <Select
        aria-label={t("dashboards.place.label")}
        value={view ?? (folderId === undefined ? "all" : `${FOLDER}${folderId}`)}
        onChange={choose}
      >
        <optgroup label={t("dashboards.place.views")}>
          <option value="all" data-detail={counts?.total}>
            {t("dashboards.folders.all")}
          </option>
          <option value="starred" data-detail={counts?.starred}>
            {t("dashboards.views.starred")}
          </option>
          <option value="recent">{t("dashboards.views.recent")}</option>
        </optgroup>
        {entries.length === 0 ? null : (
          <optgroup label={t("dashboards.folders.label")}>
            {entries.map((entry) => (
              <option key={entry.id} value={`${FOLDER}${entry.id}`} data-detail={entry.detail}>
                {entry.label}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label={t("dashboards.more.label")}>
          <option value={`${PAGE}playlists`}>{t("playlists.title")}</option>
          <option value={`${PAGE}library`}>{t("libraryPanels.title")}</option>
          {mayOpenTrash ? (
            <option value={`${PAGE}trash`}>{t("dashboards.trash.link")}</option>
          ) : null}
        </optgroup>
      </Select>
    </div>
  );
}
