## Fixed

- Redis: whole numbers beyond 9,007,199,254,740,992, such as long ids and counters, keep every digit, in tables and in JSON documents. If you have such values today, tables, variables and exports now show the exact number. A filter or a variable value you saved with the rounded number no longer matches; enter the exact one. In the JSON and NDJSON export of documents and in the API such a number in a document is now `{"$type": "int64", "value": "..."}`.
