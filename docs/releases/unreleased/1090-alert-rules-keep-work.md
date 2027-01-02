## Improved

- Alert rules: a threshold can be written with thousands separators, "10,000" in English and "10.000" in German. A number that can mean two things is asked back instead of stored as the smaller one.
- Alert rules: the preview says when the rule was changed after it was evaluated.
- Silences: a silence that ends leaves the list by itself.
- Silences: when the affected instances cannot be looked up, the dialog says so and offers to try again, instead of saying that none is affected.

## Fixed

- Alert rules: what you typed in a rule stays when a colleague saves the same rule, when you pause it, when the connection is lost for a moment, and while a save is still running, a new rule's first one included. After a colleague's save you choose which version counts.
- Alert rules: after loading the version someone else saved, your next save goes through; a failed "Save mine anyway" says why.
- Alert rules: a rule made from a panel takes the panel's constants along, and one from a document or graph panel starts with the right kind of result. A late preview of the previous data source no longer changes the rule.
- Alert rules: the chart of the condition no longer shows the values of a query or function you changed since.
- Alert rules: a rule managed by files can be paused in its editor.
- Alert rules: the instances of an open row in the list follow the state of the rule.
- Silences: an instance without labels of its own can be silenced from its row, and with two silences at once the later end is shown.
- Silences: the dialog keeps what you typed when the rule changes meanwhile. A link to an instance that no longer exists says so instead of silencing the whole rule; when its data is hidden from you, it says that.
- Alert history: filtered by a state, the timeline shows when that state ended, also for changes further back, and says so when it cannot be read or is cut short; the label filter's box follows the Back button.
- Alert history and a rule's overview: when labels are hidden from you, each line belongs to the right instance.
- The alert of a panel names an instance without a stray comma.
- Alerting: a very small number in a condition or a value, such as 0.0000001, is no longer written as 0.
