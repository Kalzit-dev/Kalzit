## Improved

- Bar charts can stack their series: **Stack series** in the bar chart options puts the queries of a category on each other, normal or as shares of 100 %. Stacked Grafana bar charts stay stacked on import.

## Fixed

- A bar chart with several queries writes the value of every bar, not only of some: values that do not fit straight above narrow bars stand upright. A value that has no room even so is left out, and the panel says how many; the tooltip shows them.
- Colour overrides now colour pie chart slices: an override for a slice's name colours that slice, an override for the value field or a fixed colour colours all of its slices.
