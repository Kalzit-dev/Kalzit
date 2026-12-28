## Fixed

- A report on a dashboard with a query variable that has no saved value takes the value the dashboard opens with, read again at every run with the creator's rights. Until now the panels that use the variable failed with "variable has no value", and the run with them.
- The other variables without a saved value also open in a report as on the dashboard: a custom variable with "All" where it is offered, else its first value, an interval with its first value, a switch with its off value, a text box empty. The report's cover lists those with a value.
- A saved list on a variable that takes only one value now counts with its first entry, as on the dashboard. Until now a report used the whole list, so such a report can show other numbers than before.
- When such a variable finds nothing to choose from, the preview, the PDF, the run and the mail about a failed run say so in plain words, in the language of the reader or of the report.
- A report page that could not be loaded because of a server error says that and offers to try again, instead of "does not exist, or you cannot see it".
