## Improved

- API: a live connection can tell who has a dashboard open and who is editing it (docs/api/live.md,
  "Presence"). It is off until a server admin turns it on, an organization can turn it off for itself,
  and everyone can choose not to be shown. Nothing of it is recorded.
- Live connections: how many a server holds at once is a setting now (`collaboration.live_connections`,
  1,000 as before). An access that was taken away ends them at once instead of within 30 seconds.
