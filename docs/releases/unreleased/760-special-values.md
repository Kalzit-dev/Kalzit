## Fixed

- PostgreSQL dates and times that are infinite or outside the calendar are left empty, and a notice counts them; `24:00:00` shows as it is.
- MySQL and MariaDB `TIME` values that are negative or longer than a day show instead of an empty cell.
- SQL Server `datetimeoffset` values show the right time.
- A report run that ends unexpectedly is recorded as failed, and the other reports go out as planned.
- An alert rule whose evaluation ends unexpectedly shows the error and runs again at its next time.
- SQL Server queries that use a reserved word as an alias need it in brackets, such as `[order]`, and the message says so.
