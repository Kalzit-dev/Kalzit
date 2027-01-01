import { Icon } from "../../components/Icon";
import { useI18n } from "../../i18n/i18n";
import { PersonAvatar } from "../../people/PersonAvatar";
import type { Mentionable } from "./api";

/** An entry of the list after "@": a person with what they do, or a team with how many they are. */
export function MentionEntry({ kind, id, name, job, members }: Mentionable) {
  const { t } = useI18n();
  const detail =
    kind === "user"
      ? job
      : t(members === 1 ? "comments.mention.teamOne" : "comments.mention.team", { count: members });
  return (
    <span className="mention-entry">
      {kind === "user" ? <PersonAvatar id={id} name={name} /> : <Icon name="members" />}
      <span className="truncate" title={name}>
        {name}
      </span>
      {detail === "" ? null : (
        <span className="mention-entry__detail truncate" title={detail}>
          {detail}
        </span>
      )}
    </span>
  );
}
