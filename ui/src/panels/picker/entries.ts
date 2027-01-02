import { barEntry } from "../bar/picker";
import { bargaugeEntry } from "../bargauge/picker";
import { distributionEntry } from "../distribution/picker";
import { documentCardEntry } from "../document/picker";
import { documentsEntry } from "../documents/picker";
import { gaugeEntry } from "../gauge/picker";
import { heatmapEntry } from "../heatmap/picker";
import { hierarchyEntry } from "../hierarchy/picker";
import { histogramEntry } from "../histogram/picker";
import { mapEntry } from "../map/picker";
import { networkEntry } from "../network/picker";
import { pathEntry } from "../path/picker";
import { piechartEntry } from "../piechart/picker";
import { schemaEntry } from "../schema/picker";
import { statEntry } from "../stat/picker";
import { stateTimelineEntry, statusHistoryEntry } from "../state/picker";
import { tableEntry } from "../table/picker";
import { textEntry } from "../text/picker";
import { timeseriesEntry } from "../timeseries/picker";
import { traceEntry } from "../trace/picker";
import { trendEntry } from "../trend/picker";
import { xyEntry } from "../xy/picker";
import type { PickerEntry } from "./entry";

/**
 * Every built-in panel type as the chart picker shows it, in the order within its group. A new
 * type adds its `picker.tsx` and a line here; `entries.test.ts` fails for a type without one.
 */
export const ENTRIES: readonly PickerEntry[] = [
  timeseriesEntry,
  stateTimelineEntry,
  statusHistoryEntry,
  heatmapEntry,
  trendEntry,
  barEntry,
  bargaugeEntry,
  piechartEntry,
  histogramEntry,
  xyEntry,
  distributionEntry,
  statEntry,
  gaugeEntry,
  tableEntry,
  textEntry,
  documentsEntry,
  documentCardEntry,
  schemaEntry,
  networkEntry,
  hierarchyEntry,
  pathEntry,
  mapEntry,
  traceEntry,
];
