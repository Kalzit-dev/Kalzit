import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { isApiError } from "../../../api/client";
import { trimWhitespace } from "../../../auth/validation";
import { FormDialog } from "../../../components/Dialog";
import { TextField } from "../../../components/TextField";
import { useI18n } from "../../../i18n/i18n";
import { type ErrorTexts, errorText } from "../errors";
import { nameMessage } from "../validation";
import "../admin.css";

/**
 * Asks for one name (a new team, renaming an organization). The name is checked as the server
 * checks names: required, at most 100 characters, no control characters.
 */
export function NameDialog({
  open,
  title,
  label,
  initial = "",
  submitLabel,
  onClose,
  onSubmit,
  errors = {},
}: {
  open: boolean;
  title: string;
  label: string;
  initial?: string;
  submitLabel: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<unknown>;
  errors?: ErrorTexts;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initial);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);
  const save = useMutation({
    mutationFn: onSubmit,
    onError: (error) => {
      // The server's answer about the name (rejected, taken) belongs to the field.
      if (isApiError(error) && error.field === "name") {
        setFieldError(
          errorText(t, error, { "validation:name": "validation.serverRejected", ...errors }),
        );
        inputRef.current?.focus();
      }
    },
  });
  const nameProblem = isApiError(save.error) && save.error.field === "name";

  function close() {
    save.reset();
    setFieldError(undefined);
    setName(initial);
    onClose();
  }

  function submit() {
    const problem = nameMessage(name);
    setFieldError(problem === undefined ? undefined : t(problem.key, problem.params));
    if (problem !== undefined) {
      inputRef.current?.focus();
      return;
    }
    save.mutate(trimWhitespace(name), {
      onSuccess: () => {
        save.reset();
        setName(initial);
        onClose();
      },
    });
  }

  return (
    <FormDialog
      open={open}
      title={title}
      onClose={close}
      initialFocus={inputRef}
      onSubmit={submit}
      submitLabel={submitLabel}
      busy={save.isPending}
      error={save.error === null || nameProblem ? null : errorText(t, save.error, errors)}
    >
      <TextField
        ref={inputRef}
        label={label}
        value={name}
        autoComplete="off"
        onValueChange={(value) => {
          setName(value);
          setFieldError(undefined);
        }}
        error={fieldError}
      />
    </FormDialog>
  );
}
