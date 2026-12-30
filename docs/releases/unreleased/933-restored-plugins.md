## Fixed

- **Plugins after restoring a backup.** Data source plugins run again after `kalzit backup restore`
  and after copying the `plugins` folder back by hand. Before, the plugin's program had lost the rights
  it needs, so the plugin did not start until it was installed again. Plugins that already stopped
  this way run again with this version.

## Checklist for Windows (manual)

- Restore a backup of a server with a data source plugin, start Kalzit, and open a dashboard that
  uses it: the panels show data.
