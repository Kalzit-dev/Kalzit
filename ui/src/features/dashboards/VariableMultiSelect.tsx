import { MultiSelect } from "../../components/MultiSelect";
import { useI18n } from "../../i18n/i18n";
import type { VariableOption } from "./api";
import { ALL_VALUE } from "./model";

/**
 * The picker of a multi-value variable: the kit's `MultiSelect` in the variable's box, with "All"
 * as an entry of its own where the variable offers it (`sentValues`).
 */
export function VariableMultiSelect({
  id,
  label,
  picked,
  options,
  truncated,
  includeAll = false,
  allowCustom = false,
  describedBy,
  framed = false,
  onChange,
}: {
  id: string;
  label: string;
  picked: readonly string[];
  options: readonly VariableOption[];
  truncated: boolean;
  /** "All" is an entry of its own: picked, it stands for every value (`sentValues`). */
  includeAll?: boolean;
  /** Values outside the list may be typed into the search and used. */
  allowCustom?: boolean;
  describedBy?: string | undefined;
  /** With a frame of its own, where no box stands around the label and the control. */
  framed?: boolean;
  onChange: (values: string[]) => void;
}) {
  const { t } = useI18n();
  return (
    <MultiSelect
      id={id}
      label={label}
      value={picked}
      options={options}
      truncated={truncated}
      all={includeAll ? { value: ALL_VALUE, label: t("dashboards.variables.all") } : undefined}
      allowCustom={allowCustom}
      appearance={framed ? "field" : "inline"}
      describedBy={describedBy}
      onChange={onChange}
    />
  );
}
