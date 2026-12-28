## Improved

- `kalzit secrets rotate` and `kalzit db copy` no longer stop at an open invitation whose secrets key
  is lost. They leave out its link and say how many there were; the invitation can still be accepted,
  and you can send it again to get a new link.
- `kalzit backup restore` also takes a plain `.db` file, as updates and the Updates page keep them in
  `updates/backups`, and replaces only the database. It checks the file first and keeps the replaced
  database next to the new one.

## Fixed

- After an interrupted restore, Kalzit also notices when the folder was copied without the file that
  holds the latest changes: it does not start and says which file is missing. The message names
  `kalzit backup restore` as the way to restore again.
- While an update is being tried, a second `kalzit serve` started by hand stops with a message and
  leaves the update to the running server. When the folder of its database is missing, for example
  because a drive is not mounted, the message names that folder.
- `kalzit backup restore` and `kalzit secrets rotate` do not run while an update is not finished.
- `kalzit secrets rotate` changes nothing when an ACME file cannot be decrypted.
- On PostgreSQL, the audit log export works when a filter contains a NUL character.
