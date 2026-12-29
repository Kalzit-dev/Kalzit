## Improved

- API tokens need the permission `rights:automate` to move a folder, dashboard, analysis or library
  panel into or out of a restricted folder or team space, or to a subfolder there that is shared with
  others, and to restore something from the trash
  when a folder above it was changed since. **If a script of yours does this today, give the role of
  its service account that permission before the update.** Other moves and restores need nothing new.
- For scripts that save dashboards or analyses: a data source the account cannot see now answers
  `422` like one that does not exist, no longer `403`. A source it sees but may not query still
  answers `403`.
- When a dashboard cannot be saved because of its data source, the message says that the source no
  longer exists or that you have no access to it.
