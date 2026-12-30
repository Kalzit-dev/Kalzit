import { Button } from "../components/Button";
import { returnWhenRemoved } from "../components/focusReturn";
import { Notice } from "../components/Notice";
import { useI18n } from "../i18n/i18n";
import type { LoadFailure } from "../lib/loadFailure";

/** In place of a part of a page that could not be loaded: what is missing, and "Try again". */
export function LoadFailedNotice({ text, failure }: { text: string; failure: LoadFailure }) {
  const { t } = useI18n();
  const asking = failure.error === null;
  return (
    <Notice
      tone="danger"
      role="alert"
      actions={
        <Button ref={returnWhenRemoved} size="small" loading={asking} onClick={failure.retry}>
          {t("common.retry")}
        </Button>
      }
    >
      {asking ? t("common.loading") : text}
    </Notice>
  );
}
