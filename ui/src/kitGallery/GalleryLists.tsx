import { EmptyState } from "../components/EmptyState";
import { IconButton } from "../components/IconButton";
import { List, Row } from "../components/List";
import { ListArea, ListRoomProvider, ListStep } from "../components/ListArea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/Table";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * Lists over the whole width (board FullWidth, frames 3 and 7). The gallery is narrower than the
 * steps, so the table is told its room here; in the app a TableScroll or a ListArea measures it. A
 * group of its own, so the pictures of the other groups stay as they are.
 */

export function WideLists() {
  const g = useGalleryText();
  return (
    <Group id="kit-wide-lists" title={g("kitGallery.wideLists")}>
      <Case name="Table shared: the name two shares, controls what they need, a column of a step">
        <div className="kit-gallery__fill" data-list-room={2}>
          <ListRoomProvider room={2}>
            <Table shared>
              <TableHead>
                <TableRow>
                  <TableHeader share="name">{g("kitGallery.name")}</TableHeader>
                  <TableHeader>{g("kitGallery.kind")}</TableHeader>
                  <TableHeader numeric>{g("kitGallery.panels")}</TableHeader>
                  <TableHeader step={2}>{g("kitGallery.changed")}</TableHeader>
                  <TableHeader actions>
                    <span className="visually-hidden">{g("kitGallery.actions")}</span>
                  </TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {[
                  { name: g("kitGallery.checkout"), count: 14, changed: "2026-10-21" },
                  { name: g("kitGallery.latency"), count: 9, changed: "2026-10-19" },
                ].map((row) => (
                  <TableRow key={row.name}>
                    <TableCell>
                      {row.name}
                      <ListStep until={2}>{row.changed}</ListStep>
                    </TableCell>
                    <TableCell label={g("kitGallery.kind")}>{g("kitGallery.dashboard")}</TableCell>
                    <TableCell label={g("kitGallery.panels")} numeric>
                      {row.count}
                    </TableCell>
                    <TableCell step={2}>{row.changed}</TableCell>
                    <TableCell actions>
                      <IconButton icon="more" label={`More for ${row.name}`} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ListRoomProvider>
        </div>
      </Case>
      <Case name="List columns, one row without a fact">
        <div className="kit-gallery__fill" data-list-room={1}>
          <ListRoomProvider room={1}>
            <List columns label={g("kitGallery.members")}>
              <Row
                title="Mira Hansen"
                facts={["Admin", g("kitGallery.twoSources"), "mira@example.com"]}
                actions={<IconButton icon="more" label="More for Mira Hansen" />}
              />
              <Row title="Jonas Weber" facts={["Viewer", null, "jonas@example.com"]} />
            </List>
          </ListRoomProvider>
        </div>
      </Case>
      <Case name="ListArea: the same list where it measures itself">
        <ListArea className="kit-gallery__fill">
          <List columns label={g("kitGallery.members")}>
            <Row title="Mira Hansen" facts={["Admin", g("kitGallery.twoSources")]} />
          </List>
        </ListArea>
      </Case>
      <Case name="EmptyState with the steps to the first entry">
        <div className="kit-gallery__fill">
          <EmptyState
            icon="dashboards"
            title={g("kitGallery.noDashboardsYet")}
            action={{ label: g("kitGallery.newDashboard"), icon: "plus", onClick: () => undefined }}
            steps={[
              { title: g("kitGallery.dataSources"), text: g("kitGallery.stepSources") },
              { title: g("kitGallery.panels"), text: g("kitGallery.stepPanels") },
              { title: g("kitGallery.members"), text: g("kitGallery.stepMembers") },
            ]}
          >
            {g("kitGallery.dashboardsCollectPanelsThat")}
          </EmptyState>
        </div>
      </Case>
    </Group>
  );
}
