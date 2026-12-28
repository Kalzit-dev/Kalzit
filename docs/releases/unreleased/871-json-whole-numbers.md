## Fixed

- Elasticsearch, OpenSearch, HTTP JSON and JSON or NDJSON files: whole numbers beyond 9,007,199,254,740,992, such as long ids, keep every digit. If you have such fields today, tables, variables and exports now show the exact number. A filter or a variable value you saved with the rounded number no longer matches; enter the exact one.
- Tables made of documents: a column with large whole numbers and fractions no longer leaves the fractions empty.
