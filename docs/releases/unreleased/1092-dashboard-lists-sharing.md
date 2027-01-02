## Improved

- Playlists: with a single dashboard the player no longer shows buttons that do nothing.

## Fixed

- Playlists: a wall screen goes on when the connection fails for a moment, and a playlist that could
  not be loaded asks again by itself. The time range can be changed while a playlist plays; the next
  dashboard starts with its own.
- Playlists: Enter in the "Tag" field adds the tag instead of saving the playlist without it, and
  every entry shows its dashboard's title, also in an organization with many dashboards.
- Import: panels that follow a data source variable keep following it, data sources are proposed also
  when their list arrives late, and a double click on "Import" opens the imported dashboard.
- Import from Grafana: changed text has to be read again before you go on, and a report that failed
  can be asked for again.
- Copy to another dashboard: a panel is only copied to a dashboard the list shows.
- Sharing: "Change expiry" shows and saves the day of your own time zone.
- Deleting a playlist or a library panel: the question no longer shows the error of an earlier one.
