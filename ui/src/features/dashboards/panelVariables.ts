import { filtersReach, variableInputs } from "./dependencies";
import {
  type PanelModel,
  storedQueryVariables,
  targetSource,
  type VariableModel,
  type VariableValues,
} from "./model";
import type { PanelQueryInput } from "./usePanelResults";

/**
 * Which variables decide a stored panel's answer: a change of any other one leaves the answer as
 * it is, so the panel does not run again. What the card draws from variables itself (its links, a
 * text panel's text) follows them without a query.
 *
 * A panel with old data after a change is worse than a query too many, so a variable is left out
 * only when nothing of the panel can depend on it. It counts when
 *
 * - its name stands anywhere in what the server runs of the panel, in whatever notation, or in the
 *   variable the panel repeats over;
 * - a variable that counts reads its options with it (chained variables);
 * - its ad hoc filters reach one of the panel's sources, or it picks one of them.
 *
 * All variables count (`null`) for a panel the server does not list (`named`): its source gets the
 * variables by name rather than from the query's text (TigerGraph's parameters, plugins), or its
 * queries live elsewhere (a library panel, a saved analysis) and may have changed since the
 * dashboard was opened. The server says it, since a viewer may not see the sources.
 */
export function variablesOfPanel(
  panel: PanelModel,
  values: VariableValues,
  saved: readonly VariableModel[],
  named: ReadonlySet<string> | undefined,
): ReadonlySet<string> | null {
  if (named?.has(panel.id) !== true) return null;
  const text = JSON.stringify([panel.targets, panel.transformations, panel.repeat ?? null]);
  const used = new Set(
    saved
      .filter(
        (variable) =>
          text.includes(variable.name) ||
          (variable.type === "adhoc" &&
            (filtersReach(variable, panel.targets, saved) ||
              panel.targets.some(
                (target) =>
                  targetSource(target.datasourceId, values, saved) === variable.datasourceId,
              ))),
      )
      .map((variable) => variable.name),
  );
  // The variables whose values decide the options of one that counts, and theirs in turn: a set
  // takes what is added while it is walked.
  for (const name of used) {
    const variable = saved.find((candidate) => candidate.name === name);
    for (const input of variable === undefined ? [] : variableInputs(variable)) used.add(input);
  }
  return used;
}

/**
 * Whether the answer asked with the values `before` is the answer to the values of now too: the
 * panel depends on none that changed. A draft is asked again with every change.
 */
export function sameAnswer(
  { panel, source, variables, variablesNamed, saved = [] }: PanelQueryInput,
  before: VariableValues,
): boolean {
  if (before === variables) return true;
  const [then, now] = [storedQueryVariables(before, saved), storedQueryVariables(variables, saved)];
  const changed = [...new Set([...Object.keys(then), ...Object.keys(now)])].filter(
    (name) => JSON.stringify(then[name]) !== JSON.stringify(now[name]),
  );
  if (changed.length === 0) return true;
  if (source !== "stored") return false;
  // Asked for both: a data source variable's value decides the source, and with it what counts.
  return [before, variables].every((values) => {
    const used = variablesOfPanel(panel, values, saved, variablesNamed);
    return used !== null && !changed.some((name) => used.has(name));
  });
}
