## Fixed

- Oracle: `BINARY_FLOAT` and `BINARY_DOUBLE` columns were empty without a word. They are still empty, but the result now says so; write `TO_NUMBER(column)` in the query to get the values. `INTERVAL` and `ROWID` columns say the same instead of showing garbled text; use `TO_CHAR(column)`.
- Oracle 23: `BOOLEAN` columns show true and false.
