## Improved

- Every colour choice in every panel offers **Custom color** with a hex code next to the palette: fixed colours, series colours, threshold steps and value mappings. A short code such as `#6ad` is taken as `#66aadd`.
- Pie charts have a **Slice order**: as in the data (as before), by value largest or smallest first, by name, or your own order, set by dragging the slices or with their arrow buttons. Each slice keeps its colour in every order. Grafana pie charts keep their slice sort on import.
- The Grafana import keeps custom colours of value mappings and fixed custom colours on every panel instead of dropping them.

## Fixed

- Custom colours now show in tables (coloured text, coloured background, gauge cells), XY charts and map areas and points coloured by thresholds; before, these fell back to a palette colour.
