---
lead: "Values that only `kalzit.toml` or the environment sets, as text in one card, always the last of its page."
since: "0.9.2"
example: file-values-card
accessibility:
  - term: "Reading"
    text: "Text, no controls. Each value is read with its name, then where it comes from."
  - term: "Values"
    text: "`null` shows “not set”. `isDefault` marks Kalzit’s own default."
rules:
  - do:
      code: 'source: "server.http_addr"'
      text: "The key to look for in the file."
    dont:
      code: '<Input disabled value="0.0.0.0:3000" />'
      text: "A control that never works."
related:
  - file: SettingRow
    note: "settings that can be changed here"
  - file: FactList
    note: "facts about one thing"
---
