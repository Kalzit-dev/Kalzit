## Fixed

- Alerting with Kalzit's own database on PostgreSQL: after a rule stored a series without a value (no data, an error, a series that is gone), later evaluations with a value could fail to be stored for up to half an hour. The rule then showed "query failed" although its query worked, and alerts and "resolved" messages came late or not at all. Every evaluation is stored now. Installations on SQLite were not affected.
- AI chat with Kalzit's own database on PostgreSQL: two messages stored in the same chat at the same moment no longer make one of them fail.
