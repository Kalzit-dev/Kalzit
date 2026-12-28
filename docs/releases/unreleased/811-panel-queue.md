## Improved

- Panels of a slow data source no longer hold up the others: panels on screen and panels of other sources go first, and saving no longer waits behind the panels of the page. Over HTTPS with HTTP/2 eight panels load at once instead of six; over HTTP/1.1 five, so many equally slow panels there take longer than before.

## Fixed

- A panel whose queries take longer than the automatic refresh interval shows its data: the refresh leaves it out until its queries have answered, and the panel's header says from when its data is.
- A panel request whose connection was lost ends and says that no answer came, instead of loading without end: after twice the server's time limit for queries and 10 seconds, 70 seconds by default.
- Choosing another time range runs every panel once instead of twice.
- The refresh icon turns while the panels load after **Refresh**.
