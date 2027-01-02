# Start page API: a person's own views

What the start page shows is a view: blocks on the grid of the dashboards (24 columns, rows of the
same height). Every member may build up to eight views of their own per organization; whoever has
none follows the default: the one of the team they work in (docs/api/access.md, "Team spaces"), else
the organization's, else Kalzit's own. The first two are read, but cannot be set yet. Implemented in `server/src/start/` and `server/src/routes/start.rs`, stored
in `start_views` (`server/migrations/additions/0002_start_views.sql`; docs/operations/updates.md
says what that means for going back to 0.9.1). The conventions of `docs/api/access.md`
("Conventions") apply: paths under `/api`, `422 validation` with `field`, unknown fields refused.

## Who may do what

- Every route is for members, and needs no permission of its own. API tokens get `403`: a service
  account has no start page.
- A view belongs to one person. Everybody else, admins and server admins included, gets `404` for
  it, the same as for an id that does not exist.
- A view gives no right. It holds references (a dashboard and a panel, a folder, an exploration, a
  team) and settings, never data and never the title of what it refers to. Each block gets its data
  from the routes of its area, which check the caller as always.
- Whether the person may use a block and read what it refers to is asked on every read. When the
  right is gone, or the thing is in the trash or deleted, the block is answered with
  `available: false` and without its settings; nothing says which of these it was. With the right,
  or the restore, the block is back as it was.
- A default is answered without the blocks the person may not use; the others move up, so there is
  no gap.
- For a folder, a panel and a graph the read right on that one thing is enough, whether it comes from
  the role, a grant or a team. The same goes for activity, whose entries each need their own.
- A view of a form this version does not know (a later version saved it), or a damaged one, is
  answered with `readable: false` and an empty `doc`; the other views work as always. It can be moved,
  reset and deleted. Saving or copying it is `409`, reason `start.view_unreadable`, so nothing it
  holds is lost by accident.
- Views go with the person, their membership, the team and the organization they belong to. Changes
  are not audited.

## Routes

All under `/api/orgs/{orgId}`.

| Method and path | Who | Answer |
|---|---|---|
| `GET /start` | member | `200 StartPage`: the own views, or the default, and the kinds of blocks the person may use |
| `GET /start/attention?kinds=` | member | `200 Attention`, see "Needs attention". `kinds` names some of them, separated by commas; an unknown one is `422`, field `kinds` |
| `POST /start/views` `{name, from, viewId?, doc?}` | member | `201 StartView`, after the other views. `from` is `empty`, `default` (the default in effect) or `view` (the own view `viewId`; any other id is `422`, field `viewId`). `doc` is what the person already changed in it; without it the view is a copy. At most 8 views (`422`) |
| `GET /start/views/{viewId}` | its person, else `404` | `200 StartView` |
| `PUT /start/views/{viewId}` `{version, name, doc}` | its person, else `404` | `200 StartView`. `409 version_conflict` with `current` when `version` is not the stored one (another device saved in between) |
| `DELETE /start/views/{viewId}` | its person, else `404` | `204`. `409 conflict` for the last view: it can only be reset |
| `POST /start/views/{viewId}/reset` | its person, else `404` | `200 StartPage`. The view becomes a copy of the default in effect and keeps its name and place; the only view is deleted instead, and the person follows the default again |
| `PUT /start/order` `{viewIds}` | member | `200 StartPage`. Every own view exactly once; a missing, foreign or unknown id is `422`, field `viewIds` |

A name has 1 to 40 characters after trimming and is unique among the person's views
(`409 conflict`, field `name`).

```ts
interface StartPage {
  origin: "own" | "team" | "org" | "builtin"; // where the views come from
  default: StartDefault;          // the one in effect, also for those with views of their own
  views: StartView[];             // the own ones in their order, or the one default
  blockTypes: StartBlockType[];   // only what the person may use
  limits: { views: 8; blocks: 24; queryBlocks: 6; bytes: 65536 };
}

interface StartDefault {
  origin: "team" | "org" | "builtin";
  name: string | null;            // the team's or the organization's; null for Kalzit's
}

interface StartView {
  id: string | null;              // null for a default, as name, version and updatedAt
  name: string | null;
  version: number | null;         // send it back with PUT
  basedOn: "org" | "team" | "builtin" | null; // the default it was made from
  updatedAt: number | null;
  readable: boolean;              // false: see above; doc is empty then
  doc: StartDocument;
}

interface StartDocument {
  schema: 1;
  blocks: StartBlock[];
  narrowOrder: string[];          // block ids from top to bottom on a phone; the others follow
}

interface StartBlock {
  id: string;                     // 1 to 64 letters, digits, - or _, once per view
  type: string;                   // see the table
  grid: { x: number; y: number; w: number; h: number };
  available: boolean;             // only in answers
  settings?: object;              // only of an available block
}

interface StartBlockType {
  type: string;
  minW: number; minH: number;     // the smallest size
  w: number; h: number;           // the size it starts with
  multiple: boolean;              // more than one per view
  queries: boolean;               // counts to limits.queryBlocks
  parts: string[];                // the kinds, buttons or steps the person may use; else empty
}
```

## The document a request sends

`{schema, blocks, narrowOrder?}` with blocks of `{id, type, grid, settings?}`. Everything wrong with
it is `422 validation`, field `doc`, and the message names the block (`blocks[3]: grid: w must be 8
to 24`):

- at most 24 blocks, at most 6 of them panels and graphs, at most 64 KiB as stored (a request body
  over 256 KiB is `413`);
- `x + w` at most 24, `y` at most 10,000, `h` at most 200, and not smaller than the kind allows;
- only the kinds and settings below, and a kind marked "once" once per view;
- a block the person may not use is refused, and so is one that refers to something they may not
  read. The message is the same as for something that does not exist.

A block that is already in the view (same id and type) and comes **without `settings`** keeps the
ones it has. That is how a block with `available: false` is sent back: it can be moved or left out,
and saving the rest works. For a new block, no `settings` means `{}`. A block whose settings did not
change is not checked for its right again.

## Blocks

Sizes are columns by rows. Left out, a setting has its default; a list left out means all of it, and
an empty one is refused.

| `type` | Right | Smallest, first size | Settings | Per view |
|---|---|---|---|---|
| `attention` | one per part: `rules`, `silences` `alerts:read`; `reports` `reports:read`; `shares` `dashboards:share`; `sources` `datasources:read`; `server` server admin | 8×3, 14×5 | `kinds` | once |
| `alertRules` | `alerts:read`; read right on the folder | 6×3, 8×5 | `states` (`ok`, `pending`, `firing`, `no_data`, `error`), `folderId`, `labels` (up to 20) | several |
| `favorites` | `dashboards` `dashboards:read` or the read right on some dashboard; `analyses` `analyses:read` or the read right on some analysis | 6×3, 8×7 | `kinds`, `display` (`list`, `cards`), `order` (`starred`, `title`) | once |
| `recents` | `dashboards` and `analyses` as for `favorites`; `queries` `datasources:query` | 6×3, 8×7 | `kinds` | once |
| `folder` | read right on the folder | 6×3, 8×7 | `folderId`, `subfolders` (`false`), `title` | several |
| `analyses` | `analyses:read` | 6×3, 8×5 | `scope` (`all`, `mine`), `shapes` (`frame`, `documents`, `graph`, `trace`) | once |
| `panel` | read right on the dashboard | 4×3, 8×5 | `dashboardId`, `panelId`, `title`, `range` (`dashboard`, `15m`, `30m`, `1h`, `3h`, `6h`, `12h`, `24h`, `2d`, `7d`, `30d`), `vars`, `refresh` (`5m`, `1m`, `15m`, `off`) | several, up to 6 with graphs |
| `graph` | read right on the exploration | 6×5, 8×7 | `explorationId`, `labels` (`true`) | several, up to 6 with panels |
| `sources` | `datasources:query` | 6×3, 8×5 | `shapes` | once |
| `activity` | `alerts:read`, or the read right on some dashboard or analysis; member of the team, read right on the folder | 6×3, 8×7 | `teamId` or `folderId`, `period` (`lastVisit`, `7d`, `14d`) | several |
| `fromYou` | `shares` `dashboards:share`; `reports` `reports:read`; `silences` `alerts:write` | 6×3, 8×5 | `kinds` | once |
| `reports` | `reports:read` | 6×3, 8×3 | `scope` (`all`, `mine`), `onlyProblems` (`false`) | once |
| `quickActions` | per button: `dashboard` `dashboards:write`; `explore` `datasources:query`; `datasource` `datasources:write`; `analysis` `analyses:write`; `alertRule` `alerts:write`; `report` `reports:write` | 4×2, 8×4 | `actions`, in the order of the buttons | once |
| `note` | none | 4×3, 8×3 | `title`, `text` (up to 4,000 characters, plain text) | several |
| `learn` | none; not while the person's tips are off (`showTips`, docs/api/shell.md) | 6×3, 8×4 | `parts` (`tip`, `next`, `handbook`, `keys`) | once |
| `firstSteps` | per step: `datasource` `datasources:write`; `explore` `datasources:query`; `dashboard` `dashboards:write`; `members` `users:read` with `users:invite` or `users:write` | 8×4, 16×6 | none | once |

A read right on some dashboard or analysis comes from a grant or a team. The lists themselves hold
only what the person may read.

The values in brackets start with the default. A block with rights per part is there as long as one
part is. A `title` has up to 200 characters. `vars` fixes variables of the dashboard and follows the
rules of a query's variables (docs/api/datasources.md, "Variables"). The `kinds` a view names may
include one the person has no right to: the block's data leaves it out.

## Needs attention

The rows of the block `attention`. Nothing is evaluated, tested or sent for it: it reads what is
stored. A kind without its right is left out, and so is one the request does not name.

```ts
interface Attention {
  rows: { kind: string; id: string; name: string | null; reason: string; at: number | null }[];
  more: boolean;                  // some kind has more than the 50 rows that are answered
}
```

| `kind`, in this order | Right | Rows | `reason` | `at` |
|---|---|---|---|---|
| `rules` | `alerts:read` | rules that are not paused, once, in their most severe state | `firing`, `error`, `noData` | since |
| `sources` | `datasources:read` on the source | the last connection test failed | `unreachable` | since |
| `reports` | `reports:read`, and the read right on the dashboard | the person's own, not paused | `suspended`, `failed` (the last finished run) | since |
| `shares` | `dashboards:share` | the person's own public links of dashboards, of the 20 that end first | `suspended`, `ending` (within 7 days) | until; `null` when suspended |
| `silences` | `alerts:read` | silences in effect | `ending` (within 2 hours) | until |

`name` is the name of the rule, source or report, the title of the linked dashboard (`null` when the
person may not read it any more), or the comment of the silence. No row has labels, values or error
texts. The kind `server` has no rows yet.

## Kalzit's default

Needs attention, your data, favorites, recently used, activity, from you and learning. While the
organization lacks a data source, a dashboard or a second member, and the person may add it, the
first steps stand in front.

## Reasons

| Reason | Params | Code | When |
|---|---|---|---|
| `start.views_full` | `max` | `422 validation` | one view more than a person may have |
| `start.blocks_full` | `max` | `422 validation` on `doc` | more blocks than a view holds |
| `start.queries_full` | `max` | `422 validation` on `doc` | more panels and graphs than a view holds |
| `start.view_too_large` | `max`, in KB | `422 validation` on `doc` | the document is too large as stored |
| `start.last_view` | | `409 conflict` | the last view was to be deleted |
| `start.view_unreadable` | | `409 conflict` | saving or copying a view this version cannot read |
