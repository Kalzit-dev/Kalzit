## Fixed

- The AI chat can run a panel whose query variable has no saved value: it takes the value the dashboard opens with. If the variable finds nothing to choose from, the chat says so.
- When a query variable in a report waits for another variable that has nothing to choose from, the reason names that one instead of pointing to the server log.
- The AI chat applies the excluded fields of a source to variables as well.
- If one saved variable value no longer works, the AI chat keeps the other saved values.
- When a data source has fields excluded from AI, an error in the AI chat says in plain words what failed, without the source's own text; the codes stand below as technical details. The panel and Explore still show the whole error.
- The AI chat says that fields are excluded from AI only when that is why an error comes without its details.
- Excluded fields also apply to values that a schema lists, for example label values of logs, in the AI chat, Explain and Draft.
