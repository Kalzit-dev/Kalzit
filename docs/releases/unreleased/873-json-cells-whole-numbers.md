## Fixed

- Whole numbers beyond 9,007,199,254,740,992 inside JSON values keep every digit: JSON columns of PostgreSQL, MySQL, Oracle, BigQuery, Snowflake and Databricks, and lists and maps of ClickHouse (there up to 64 bits). If you have such values today, tables, variables and exports now show the exact number. A filter, a variable value or a value mapping you saved with the rounded number no longer matches; enter the exact one. In the JSON export and the API such a number is `{"$type": "int64", "value": "..."}`.
- ClickHouse: columns of the types Int128, UInt128, Int256 and UInt256 keep every digit.
