## Improved

- Panels of a slow data source no longer hold up the others: panels on screen and panels of other sources go first, and saving never waits for a panel. When Kalzit is reached over HTTPS with HTTP/2, eight panels load at once instead of six.

## Fixed

- A panel whose queries take longer than the automatic refresh interval shows its data: the refresh leaves it out until its queries have answered, and the panel's header says from when its data is.
- Choosing another time range runs every panel once instead of twice.
- The refresh icon turns while the panels load after **Refresh**.
