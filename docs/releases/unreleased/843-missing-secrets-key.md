## Fixed

- When the secrets key is missing, Kalzit no longer makes a new one as long as any password, token
  or key is stored. It stops and says what needs the key and how to give it back. Until now it
  only looked at data sources, AI providers and contact points. See
  [Backup and restore](../../guide/backup.md).
