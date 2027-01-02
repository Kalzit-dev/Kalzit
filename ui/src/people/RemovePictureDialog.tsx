import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ConfirmDialog } from "../components/Dialog";
import { errorText } from "../features/admin/errors";
import { useI18n } from "../i18n/i18n";
import { showToast } from "../lib/toasts";
import { removeMemberPicture, removeUserPicture } from "./api";
import { PEOPLE_KEY } from "./people";

interface RemovePictureDialogProps {
  /** Whose picture; null: the dialog is closed. */
  person: { id: string; name: string } | null;
  /** The organization whose member it is; without it the server administration asks. */
  orgId?: string;
  onClose: () => void;
}

/**
 * Asks before an administrator takes someone's picture away: only the person can bring it back.
 */
export function RemovePictureDialog({ person, orgId, onClose }: RemovePictureDialogProps) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: ({ id }: { id: string; name: string }) =>
      orgId === undefined ? removeUserPicture(id) : removeMemberPicture(orgId, id),
    onSuccess: async (_, { id, name }) => {
      onClose();
      showToast({ message: t("people.picture.removedOf", { name }) });
      await queryClient.invalidateQueries({ queryKey: [PEOPLE_KEY, id] });
    },
  });
  return (
    <ConfirmDialog
      open={person !== null}
      title={t("people.picture.removeOf")}
      confirmLabel={t("admin.common.remove")}
      busy={remove.isPending}
      error={remove.error === null ? null : errorText(t, remove.error)}
      onCancel={() => {
        remove.reset();
        onClose();
      }}
      onConfirm={() => {
        if (person !== null) {
          remove.mutate(person);
        }
      }}
    >
      {t("people.picture.removeOfText", { name: person?.name ?? "" })}
    </ConfirmDialog>
  );
}
