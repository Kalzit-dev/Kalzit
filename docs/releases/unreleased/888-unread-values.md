## Fixed

- PostgreSQL, MySQL, MariaDB, SQL Server, SQLite, Oracle, ClickHouse (native) and Redis: a value Kalzit does not read, such as binary data or a spatial type, looked like a missing value. The cell now says `(binary, 12 B)` or `(not read: GEOMETRY)`, also in CSV and Excel files and in reports. Existing alert rules keep their series; a rule whose own value is binary now ends in an error that says so. Joins, comparisons and clicks never treat two such cells as the same value.

## Checklist for Windows (manual)

- [ ] Open a table panel on a SQLite table with a BLOB column: the cells show `(binary, … B)`, NULLs stay empty, and the CSV export shows the same.
