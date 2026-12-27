import { familyOf } from "../datasources/queryKinds";
import { filtersReach, variableInputs } from "./dependencies";
import {
  type PanelModel,
  storedQueryVariables,
  targetSource,
  type VariableModel,
  type VariableValues,
  valueList,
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
 * All variables count (`null`) where the browser cannot tell: a panel whose queries live elsewhere
 * (a library panel, a saved analysis), which may have changed since the dashboard was opened; and
 * a source that gets the variables by name rather than from the query's text (TigerGraph's
 * parameters, plugins) or whose kind the person cannot see.
 */
export function variablesOfPanel(
  panel: PanelModel,
  values: VariableValues,
  saved: readonly VariableModel[],
  kindOf: (datasourceId: string) => string | undefined,
): ReadonlySet<string> | null {
  if (panel.libraryPanelId !== undefined || panel.analysisId !== undefined) return null;
  for (const target of panel.targets) {
    if (!readsByName(kindOfTarget(target.datasourceId, values, saved, kindOf))) return null;
  }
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
  { panel, source, variables, saved = [] }: PanelQueryInput,
  before: VariableValues,
  kindOf: (datasourceId: string) => string | undefined,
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
    const used = variablesOfPanel(panel, values, saved, kindOf);
    return used !== null && !changed.some((name) => used.has(name));
  });
}

/** Whether queries of this kind take a variable only where their text names it. */
function readsByName(kind: string | undefined): boolean {
  const family = kind === undefined ? undefined : familyOf(kind);
  return family !== undefined && family !== "plugin" && family !== "gsql";
}

/** The kind of a target's source; a data source variable offers sources of one kind only. */
function kindOfTarget(
  datasourceId: string,
  values: VariableValues,
  saved: readonly VariableModel[],
  kindOf: (datasourceId: string) => string | undefined,
): string | undefined {
  const variable = datasourceId.startsWith("$")
    ? saved.find((v) => v.type === "datasource" && v.name === datasourceId.slice(1))
    : undefined;
  if (variable === undefined) return kindOf(datasourceId);
  const [picked] = valueList(values[variable.name]);
  return variable.datasourceKind ?? (picked === undefined ? undefined : kindOf(picked));
}
