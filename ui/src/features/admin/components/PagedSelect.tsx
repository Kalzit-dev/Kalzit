import {
  PagedSelect as KitPagedSelect,
  type PagedSelectProps,
} from "../../../components/PagedSelect";
import { useI18n } from "../../../i18n/i18n";
import { errorText } from "../errors";
import "../admin.css";

export type { PagedSelectOption as PickerOption } from "../../../components/PagedSelect";

/** The kit's `PagedSelect` over one of the administration's lists: its error in plain words. */
export function PagedSelect({
  error,
  ...rest
}: Omit<PagedSelectProps, "error"> & {
  error: unknown;
}) {
  const { t } = useI18n();
  return (
    <KitPagedSelect
      {...rest}
      error={error === null || error === undefined ? undefined : errorText(t, error)}
    />
  );
}
