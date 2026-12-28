## Improved

- `kalzit secrets rotate` and `kalzit db copy` no longer stop at an open invitation whose secrets key
  is lost. They leave out its link and say how many there were; the invitation can still be accepted,
  and you can send it again to get a new link.

## Fixed

- After an interrupted restore, Kalzit also notices when the folder was copied without the file that
  holds the latest changes: it does not start and says which file is missing. The message names
  `kalzit backup restore` as the way to restore again.
- While an update is being tried, a second `kalzit serve` started by hand stops with a message and
  leaves the update to the running server.
- On PostgreSQL, the audit log export works when a filter contains a NUL character.
