## Improved

- **Your existing Jira data sources now keep answers for 60 seconds, like new ones.** Jira panels
  may therefore be up to 60 seconds old; in return they open faster and use up less of Jira's
  request limit. **Refresh**, alert rules and reports still ask Jira anew. This also switches the
  cache on again where you had switched it off before the update. To switch it off, open the source
  under **Data sources** and switch off **Cache answers on the server** in the section **Cache**.
  Sources whose cache was already on keep their time. For sources managed from files the file
  decides; if it says nothing about the cache, it is on for 60 seconds as well.
