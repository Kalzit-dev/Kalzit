## Improved

- Stack tables: a column of whole numbers and a column of numbers with the same name become one column of numbers.

## Fixed

- InfluxDB: whole numbers beyond 9,007,199,254,740,992 keep every digit in Flux, InfluxQL and SQL answers. In Flux answers, columns of whole numbers, such as the result of `count()`, are now of the type whole number instead of number. Saved panels, steps and alert rules keep working.
- InfluxDB 2: the connection test shows the version without a leading "v", as for the other sources.
