import type { PickerEntry } from "../picker/entry";

export const traceEntry: PickerEntry = {
  type: "trace",
  group: "trace",
  needs: { trace: true, frame: { traceList: true } },
  words: "trace spans wasserfall waterfall tempo jaeger dienste services opentelemetry",
  loadMini: () => import("./mini").then((module) => module.traceMini),
};
