## Improved

- Lists use the whole width of the window: dashboards, data sources, saved analyses, alerting, reports and their runs, versions, trashes, and the lists of the administration. Their columns grow together, the name takes twice the room of the others, and the actions stand at the right edge.
- On a wide screen the lists of data sources, dashboards, saved analyses, alert rules, contact points, reports and conversations show more columns, for example address, who changed an entry, folder or time zone. You see only what you were allowed to see before.
- Dashboards as cards, library panels and the kinds of a new data source are tiles of one width, as many side by side as fit.
- Every empty state looks the same: a frame as wide as what will stand there (a list, a section of the settings, the panels of a new dashboard), with its text and its button at the left. In a narrow place, in a panel and on a phone it stays the small centred field. Reports names the three steps to the first report.
- Notices stay easy to read on a wide screen: the tint goes over the whole width, the lines of text do not.

## Kit

- ListArea, ListStep, ListRoomProvider: new. A list measures its own width and tells its columns how much room there is.
- Table: `shared` columns; TableHeader with `share`, `step` and `numeric`, TableCell with `step` and `numeric`.
- List: `columns`, facts with a `step`, several facts in one column, `null` for one a row does not have and `wide` for an address.
- EmptyState: one frame with its text at the left edge, `steps` to the first entry, `compact` in a box among others. It follows the width of its own place.
- Notice: lines of text at most as long as in Prose.
