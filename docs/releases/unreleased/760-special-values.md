## Fixed

- PostgreSQL dates and times that are infinite or outside the calendar are left empty, and a notice counts them; `24:00:00` shows as it is.
- MySQL and MariaDB `TIME` values that are negative keep their sign, and those longer than a day show instead of an empty cell.
- SQL Server `datetimeoffset` values show the right time. Times with an offset other than UTC were off by that offset, so dashboards and alert rules that use them change after the update.
- Days after the year 9999 are written in full in exports and steps.
- A report run that ends unexpectedly is recorded as failed, and the other reports go out as planned.
- An alert mail that ends early is tried again only for the people it has not reached yet.
- An alert rule whose evaluation ends unexpectedly shows the error and runs again at its next time.
- SQL Server queries take only what SQL Server has in a `SELECT`, and need reserved words in brackets when they are names, such as `[order]`. The message names the part. `GROUP BY ALL` is no longer taken, and a number needs a space before the word behind it (`1 AS x`).
- SQL queries need ordinary line breaks: a line that ends in another character, such as a carriage return alone, is refused with a message.
- The SQL Server cheat sheet entry for distinct values is a query SQL Server takes (`SELECT DISTINCT TOP 100 ...`).
- Hints in Databricks queries (`/*+ BROADCAST(t) */`) take only names and numbers.
