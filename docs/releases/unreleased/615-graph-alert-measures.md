## Improved

- Graph alert rules take steps: in step 1 of the rule editor, "Schritt hinzufügen" offers the same catalog and cards as Explore (up to 20 graph steps), and each card says whether its step ran in the database's own library or on the Kalzit server.
- Graph alert rules measure more than counts: the "Messgröße" counts per label or type, the communities and the largest community of a step, cycles, bridges and articulation points, and any number a step writes on the nodes (highest, lowest, mean, sum, or how many nodes lie above or below a threshold). When the measure needs a step the list lacks, the editor offers to insert it. See [Alerting](../../guide/alerting.md).
- "Jetzt auswerten" shows a graph rule's measure and value, the step it read and where that step ran; a graph the source cut is never measured, except a plain count (and a cycles step cut at its own limit), which counts as a lower bound.

## Checklist for Windows (manual)

- Create a graph rule on a Neo4j source, choose the measure "Anzahl Communities", click "Schritt einfügen", run "Jetzt auswerten": the preview names the measure, its value and where step 1 ran; save the rule.
- Open the rule as a viewer: the list and the rule show its states, not its measure.
