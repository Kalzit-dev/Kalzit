import type { ButtonHTMLAttributes } from "react";
import { Icon, type IconName } from "./Icon";
import "./actionTile.css";

export interface ActionTileProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "type" | "className" | "children" | "title"
  > {
  /** The drawing over the name. */
  icon: IconName;
  /** What it starts; cut in a narrow tile, whole in its title. */
  label: string;
}

/**
 * An action as a tile, icon over name, among others of its kind: the visualizations a new panel
 * can start with. The place lays the tiles out. A tile that is chosen and stays so is a
 * `ChoiceCard` or a `PictureTile`.
 */
export function ActionTile({ icon, label, ...rest }: ActionTileProps) {
  return (
    <button type="button" className="action-tile" {...rest}>
      <Icon name={icon} />
      <span className="action-tile__label" title={label}>
        {label}
      </span>
    </button>
  );
}
