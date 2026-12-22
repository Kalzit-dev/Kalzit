## Fixed

- Alerting with Kalzit's own database on PostgreSQL (versions 0.7.0 to 0.8.8): once a series without a value (no data, an error, a series that is gone) had been stored, evaluations with a value could fail to be stored, again and again, also those of other rules and other organizations. Rules then showed "The query failed." although their query worked, and alerts and "resolved" messages came late or not at all. Every evaluation is stored now. Installations on SQLite were not affected.
- AI chat with Kalzit's own database on PostgreSQL: two messages stored in the same chat at the same moment no longer make one of them fail.
