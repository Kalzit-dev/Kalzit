## Improved

- Dashboards: with the new server setting "Selection at the data source" (off by default), a
  panel's stored query can be narrowed to a selection without a filter variable, on SQL sources,
  Prometheus, Loki, Elasticsearch and OpenSearch. The answer says for each filter whether the
  source applied it, and why not. The marking itself in the panels follows in its own changes.
- Ad hoc filters: comparisons with a list of values and with a range, for one run; they cannot be
  saved with a dashboard, public link, snapshot or report.
