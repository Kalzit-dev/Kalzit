## Fixed

- When the secrets key is missing, Kalzit no longer makes a new one as long as any password, token
  or key is stored. It stops and says what needs the key and how to give it back; until now only
  the passwords of data sources were looked at. See [Backup and restore](../../guide/backup.md).
