## Improved

- Panels and tabs of yours that ask for exactly the same at the same time share one query, so the
  data source is asked once and the last panel is there sooner. **Refresh** still asks it anew.
- Jira data sources keep answers for 60 seconds by default, like databases do, so opening a
  dashboard again uses up less of Jira's request limit. You can change or turn this off under
  **Cache** in the data source's settings; sources where it was set before keep their setting.
