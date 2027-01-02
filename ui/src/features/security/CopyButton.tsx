import { useState } from "react";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { useI18n } from "../../i18n/i18n";
import { writeClipboard } from "../../lib/clipboard";

/**
 * Copies `text` and says on the button for a moment whether it worked: it stands on the sign-in
 * page too, which has no notifications.
 */
export function CopyButton({ text, label, done }: { text: string; label: string; done: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <Button
      onClick={() => {
        void writeClipboard(text).then((worked) => {
          setCopied(worked);
          window.setTimeout(() => setCopied(null), worked ? 2000 : 4000);
        });
      }}
    >
      <Icon name={copied === null ? "copy" : copied ? "check" : "alert"} />
      <span aria-live="polite">
        {copied === null ? label : copied ? done : t("security.copyRefused")}
      </span>
    </Button>
  );
}
