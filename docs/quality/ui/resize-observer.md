# ResizeObserver: measuring element sizes without the "loop" error

Follow-ups found while fixing the "ResizeObserver loop" error on the panel editor (#460, released
with 0.8.2). File references are on `origin/main` at `441cd7f4`.

| Id | Severity | Status |
|---|---|---|
| RO-1 | major | partly fixed in 0.9.0 (#918) and 0.9.2, the rest moves to 0.9.3 |
| RO-2 | minor | fixed in 0.9.0 (#918) |
| RO-3 | minor | partly fixed in 0.9.2, the rest moves to 0.9.3 with RO-1 |

## RO-1 useElementSize still commits inside the observer callback

- **Where:** `ui/src/panels/useElementSize.ts:52-80` (the shared observer calls `flushSync` for
  every real size change). Workarounds elsewhere: `ui/src/components/FloatingTooltip.tsx:118-128`
  (a tooltip is observed only from the next frame on) and
  `ui/src/features/datasources/editors/CodeMirrorEditor.tsx:185-187` (the editor is built in a
  layout effect so the observer's `flushSync` cannot run it).
- **Problem:** #460 removed only the trigger for a same-size report. For a real size change the
  callback still renders in `flushSync`, which first flushes React's pending passive effects. An
  unrelated state change waiting in those effects (data that arrived, a pane that mounts) commits
  in the same frame, can change other observed boxes, and the browser reports "ResizeObserver
  loop completed with undelivered notifications". Each new component that mounts at the wrong
  moment needs its own workaround, as the two above show.
- **Proposed fix:** one shared measuring approach that never commits unrelated state inside the
  observer callback (for example: record the sizes in the callback, render them with the next
  animation frame or with a store that only the measuring components read, and keep the
  before-paint behaviour only where a layout jump is visible), then remove the two workarounds.
  Add an e2e diagnostic that, when the loop error fires, records which observed boxes changed in
  that frame, so the next case names its cause instead of only the error.
- **Status:** partly fixed in 0.9.0 (#918). The dashboard's toolbar observed all its controls anew
  whenever one came or went; when a chart's commit in the callback changed one, all their reports
  were due in the same frame. It now asks only for new controls, in the next frame. The cut-text
  tooltip (`useEllipsisTitle`, in every select) observed its element anew with each new text; it
  now keeps observing it.
  `ui/e2e/size-reports.spec.ts` covers it. The commit inside the callback, the two workarounds and
  a control that really changes its size in that commit stayed after 0.9.0: sizes rendered in the next
  frame draw a chart one frame after its panel, which has to be weighed first.
  In 0.9.2 two more parts are fixed. The panel editor's column, as high as its content on a phone,
  rendered inside the report of its own height; that render put the query editor in place of its
  stand-in (825 to 847 px) when a variable's values arrived with it. The column and the cut texts
  are now watched by `quietResizeObserver` (`ui/src/lib/`), which rests during such a render and
  reports in the next frame. And the e2e guard names the boxes that could not be reported. What
  arrives on the page with such a render is observed from the next frame on (`sizeObserver`, same
  file, used by all observers but the tooltip, which has its own answer, and those on pages without
  charts; a unit test holds the list): a table's first size had graphs rendered with it,
  whose parts were then observed too late for that frame (`graph-style.spec.ts`, run 53287258471).
  Still open: charts that change each other's size in one commit, and the two workarounds. They
  move to 0.9.3, because sizes rendered in the next frame draw a chart one frame after its panel.

## RO-2 Missing unit tests for useElementSize

- **Where:** `ui/src/panels/useElementSize.ts` (tests next to it).
- **Problem:** the cases that caused or nearly caused the loop are not covered by unit tests: a
  change of the root font size only (rem-based sizes change, the pixel box may not), the same
  size reported again after the observed element was swapped for another, and a hidden element
  reported as 0 x 0 that comes back with a different size.
- **Proposed fix:** unit tests for these three cases with a fake ResizeObserver, asserting how
  many renders each report causes and which size the hook returns.
- **Status:** fixed in 0.9.0 (#918), `ui/src/panels/useElementSize.test.tsx`.

## RO-3 SegmentedControl changes its layout inside its observer callback

- **Where:** `ui/src/components/SegmentedControl.tsx`, the width check (`check`).
- **Problem:** the callback stacks or unstacks the group at once and observes the group's parent,
  whose height changes with it. A resize that crosses that width can report the loop error. Found
  by reading the code; no test has failed on it.
- **Proposed fix:** run the check in the next frame.
- **Status:** partly fixed in 0.9.2: a group that arrives while sizes are being delivered is observed
  from the next frame on (`sizeObserver`, see RO-1) and is no loop. The change inside the callback stays; it
  moves to 0.9.3 together with the rest of RO-1, because both need the same way of measuring.
