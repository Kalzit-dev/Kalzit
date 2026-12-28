## Improved

- Panels and tabs of yours that ask for exactly the same at the same time share one query, so the
  data source is asked once and the last panel is there sooner. **Refresh** still asks it anew.
- New Jira data sources keep answers for 60 seconds, like databases do, so opening a dashboard
  again uses up less of Jira's request limit. **Jira data sources you have already added in Kalzit
  stay as they are, without the cache:** open the source under **Data sources** and
  switch on **Cache answers on the server** in the section **Cache**.
- A new data source keeps only the settings you changed and follows Kalzit's defaults for the
  rest. The connection and its security are always kept as the form showed them.
