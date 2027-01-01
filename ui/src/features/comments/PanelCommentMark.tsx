import { Button } from "../../components/Button";
import { useI18n } from "../../i18n/i18n";
import { type CommentsHub, usePanelComments } from "./hub";

/**
 * The mark in a panel's header: how many open threads it has; a press shows them. Nothing while
 * there are none. It follows the count by itself, so a new comment draws this mark and no panel.
 */
export function PanelCommentMark({
  hub,
  panelId,
  title,
}: {
  hub: CommentsHub;
  panelId: string;
  title: string;
}) {
  const { t } = useI18n();
  const count = usePanelComments(hub, panelId);
  if (count === 0) {
    return null;
  }
  return (
    <Button
      variant="ghost"
      size="small"
      icon="channel"
      // A note between people, no part of the panel's picture.
      data-no-image=""
      aria-label={t(count === 1 ? "comments.mark.one" : "comments.mark.many", { count, title })}
      onClick={() => hub.showPanel(panelId)}
    >
      {count}
    </Button>
  );
}
