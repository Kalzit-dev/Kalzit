## Improved

- SQL Server queries name a table with up to three parts (`database.schema.table`). A longer name is refused with a message that says what to write instead. Saved queries, dashboards, alert rules and reports with a longer name stop working until you rewrite them: add the other server as a data source of its own, choose it for the query, and name the table there as `database.schema.table`.
