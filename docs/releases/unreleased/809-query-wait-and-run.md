## Improved

- When a query gets no result in time, the error says why and what helps: it ran too long, your
  other queries took all free places, or the server was busy.

## Fixed

- On dashboards with many slow panels, the last ones no longer fail with a time limit while they
  only waited for the others: a query's time starts when it runs.
