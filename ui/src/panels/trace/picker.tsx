import { toNumber } from "../frame";
import { Bar, BOX } from "../picker/draw";
import type { MiniInput, PickerEntry } from "../picker/entry";
import { spanEnd, spanRows } from "./model";

const ROWS = 12;

/** The waterfall of the first trace, or the durations of a list of traces. */
function mini({ sample }: MiniInput) {
  const spans = sample.spans;
  if (spans.length === 0) {
    const durations = sample.even[0]?.fields.find((field) => field.name === "duration");
    const values = (durations?.values ?? []).slice(0, 6).map((value) => toNumber(value) ?? 0);
    const longest = Math.max(...values, 0);
    if (longest <= 0) return null;
    const step = BOX.height / values.length;
    return values.map((value, index) => (
      <Bar
        // biome-ignore lint/suspicious/noArrayIndexKey: rows keep their order
        key={index}
        x={BOX.left}
        y={BOX.top + index * step + 1}
        width={(value / longest) * BOX.width}
        height={step - 3}
        quiet
      />
    ));
  }
  const start = Math.min(...spans.map((span) => span.start));
  const total = Math.max(...spans.map(spanEnd)) - start || 1;
  const rows = spanRows(spans).slice(0, ROWS);
  const step = BOX.height / rows.length;
  return rows.map(({ span }, index) => {
    const error = span.status === "error";
    return (
      <g key={span.spanId} className={error ? "tone--critical" : undefined}>
        <Bar
          x={BOX.left + ((span.start - start) / total) * BOX.width}
          y={BOX.top + index * step + step * 0.15}
          width={Math.max(1, (span.duration / total) * BOX.width)}
          height={Math.min(step * 0.7, 8)}
          quiet={!error}
        />
      </g>
    );
  });
}

export const traceEntry: PickerEntry = {
  type: "trace",
  group: "trace",
  needs: { trace: true, frame: { traceList: true } },
  words: "trace spans wasserfall waterfall tempo jaeger dienste services opentelemetry",
  mini,
};
