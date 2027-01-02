## Improved

- Dashboards: when somebody else saves a dashboard you are editing, the page says so at once and keeps your changes; saving asks which version to keep.
- Dashboards: a dashboard that could not be loaded offers "Try again".

## Fixed

- Dashboards: unsaved changes no longer vanish when the page reads a newer version, for example after a short loss of the connection. They also come back after a reload when the dashboard was saved by someone else in between.
- Dashboards: a save on its way can no longer be cancelled for show and then be stored all the same; without a connection, saving says so at once and sends nothing later. When an answer takes longer than 15 seconds, the dialog says so and can be left; a save that arrives after that is taken over without closing or losing anything. The same holds for a panel edited from the view.
- Dashboards: a dashboard you may no longer read does not come back on screen after a lost connection.
- Dashboards: unsaved changes that cannot be brought back after a reload are named instead of vanishing without a word.
- Dashboards: a failed read in the background no longer replaces an open dashboard, the list of dashboards, the versions or the trash with an error.
- Dashboards: Undo of a deleted, duplicated or pasted panel also works after saving, and Undo of a duplicate or a pasted panel puts the panels below back in their places.
- Dashboard settings: a folder chosen there is kept when you cancel the save dialog and save later.
- Dashboard settings: after the fixed values of a variable changed, the dashboard no longer goes on with a value the variable does not have any more, and a new variable gets a name that is free.
- Playlists: on a phone the buttons stand below the time range and refresh when a panel is shown alone, instead of overlapping them.

## Kit

- Dialog: new property `locked`, for a change on its way that cannot be taken back: the close button, Escape and Back wait for the answer.
