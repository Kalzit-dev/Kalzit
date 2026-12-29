## Fixed

- Oracle: a query with a `BINARY_FLOAT` or `BINARY_DOUBLE` column showed it empty, an `INTERVAL` column showed garbled text, and a `ROWID` column could make the columns after it wrong. Kalzit now refuses such a query and says what to write instead: `CAST(column AS NUMBER)`, `TO_CHAR(column)` or `ROWIDTOCHAR(column)`. A panel, an alert rule or a report with such a query, also through `SELECT *`, shows this error until you change the query.
- Oracle 23: `BOOLEAN` columns show true and false.
