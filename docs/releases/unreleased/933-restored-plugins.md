## Fixed

- **Plugins after restoring a backup.** On Linux, data source plugins start again after
  `kalzit backup restore`. Before, the plugin's program was no longer executable ("Permission
  denied"). Plugins that stopped this way run again with this version, without a new installation.
- On Windows, a plugin can read the files of its own package again after `kalzit backup restore`.
