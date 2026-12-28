## Fixed

- A report on a dashboard with a query variable that has no saved value takes the value the dashboard opens with, read again at every run with the creator's rights. Until now the panels that use the variable failed with "variable has no value", and the run with them.
- When such a variable finds nothing to choose from, the preview, the PDF, the run and the mail about a failed run say so in plain words, in the language of the reader or of the report.
- A report page that could not be loaded because of a server error says that and offers to try again, instead of "does not exist, or you cannot see it".
