import { useState } from "react";
import { Icon } from "../components/Icon";
import { IconButton } from "../components/IconButton";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * The variants of the icon button and the icons of the chat (board Ask091, K8 and K15). A group of
 * its own, so the pictures of the other groups stay as they are.
 */

const none = () => undefined;

export function IconButtons() {
  const g = useGalleryText();
  const [rating, setRating] = useState<"up" | "down" | null>("up");
  const rate = (value: "up" | "down") => () => setRating(rating === value ? null : value);
  return (
    <Group id="kit-icon-buttons" title={g("kitGallery.iconButtons")}>
      <Case name="IconButton: ghost, secondary, primary; small, medium, large">
        <IconButton icon="copy" label={g("kitGallery.ghost")} size="small" />
        <IconButton icon="copy" label={g("kitGallery.ghost")} />
        <IconButton icon="copy" label={g("kitGallery.ghost")} size="large" />
        <IconButton
          icon="copy"
          label={g("kitGallery.secondary")}
          variant="secondary"
          size="small"
        />
        <IconButton icon="copy" label={g("kitGallery.secondary")} variant="secondary" />
        <IconButton
          icon="copy"
          label={g("kitGallery.secondary")}
          variant="secondary"
          size="large"
        />
        <IconButton icon="plus" label={g("kitGallery.primary")} variant="primary" size="small" />
        <IconButton icon="plus" label={g("kitGallery.primary")} variant="primary" />
        <IconButton icon="plus" label={g("kitGallery.primary")} variant="primary" size="large" />
      </Case>
      <Case name="IconButton, round: small, medium, large, blocked with a reason">
        <IconButton
          icon="send"
          label={g("kitGallery.sendSmall")}
          variant="primary"
          shape="round"
          size="small"
        />
        <IconButton icon="send" label={g("kitGallery.send")} variant="primary" shape="round" />
        <IconButton
          icon="send"
          label={g("kitGallery.sendLarge")}
          variant="primary"
          shape="round"
          size="large"
        />
        <IconButton
          icon="send"
          label={g("kitGallery.sendBlocked")}
          variant="primary"
          shape="round"
          disabledReason={g("kitGallery.writeAQuestion")}
        />
        <IconButton icon="stop" label={g("kitGallery.stop")} variant="secondary" shape="round" />
      </Case>
      <Case name="IconButton: pressed, not pressed, blocked with a reason, a drawing of another set">
        <IconButton
          icon="thumbUp"
          label={g("kitGallery.helpful")}
          size="small"
          pressed={rating === "up"}
          onClick={rate("up")}
        />
        <IconButton
          icon="thumbDown"
          label={g("kitGallery.notHelpful")}
          size="small"
          pressed={rating === "down"}
          onClick={rate("down")}
        />
        <IconButton
          icon="trash"
          label={g("kitGallery.remove")}
          disabledReason={g("kitGallery.youMayOnlyRead")}
          onClick={none}
        />
        <IconButton
          icon={
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M12 3 21 12 12 21 3 12Z" fill="currentColor" />
            </svg>
          }
          label={g("kitGallery.ghost")}
          size="small"
        />
      </Case>
      <Case name="Icon: send, stop, thumbUp, thumbDown at 16 and 24 px">
        <Icon name="send" />
        <Icon name="stop" />
        <Icon name="thumbUp" />
        <Icon name="thumbDown" />
        <Icon name="send" size="xl" />
        <Icon name="stop" size="xl" />
        <Icon name="thumbUp" size="xl" />
        <Icon name="thumbDown" size="xl" />
      </Case>
    </Group>
  );
}
