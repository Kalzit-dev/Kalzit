import "../dashboards/ui/shared.css";
import "./patterns.css";
import { useId, useState } from "react";
import type { ParameterType } from "../../api/generated/shapes";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Field, FieldError, Textarea } from "../../components/Field";
import { Form } from "../../components/Form";
import { Hint } from "../../components/Hint";
import { Select } from "../../components/Select";
import { useI18n } from "../../i18n/i18n";
import { DEFAULT_MAX_VALUES, readList } from "./pattern";
import { TYPE_TEXT } from "./sentence";

const LIST_TYPES: ParameterType[] = ["stringList", "integerList", "floatList", "idList"];

/**
 * "Werte einfügen" (board Graph083, frame 7): a column from a table, a list or a CSV line becomes
 * one list variable. Kalzit splits, leaves out repeats and empty lines, checks the type and says
 * what it did; the values travel as a parameter, never as query text.
 */
export function PasteValuesDialog({
  name,
  type,
  initial,
  onAccept,
  onClose,
}: {
  name: string;
  type: ParameterType;
  initial: string;
  onAccept: (values: string[], type: ParameterType) => void;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const id = useId();
  const [text, setText] = useState(initial);
  const [listType, setListType] = useState<ParameterType>(type);
  const read = readList(text, listType);
  const tooMany = read.values.length > DEFAULT_MAX_VALUES;
  const number = (n: number) => n.toLocaleString(language);
  const accept = (values: string[]) => {
    onAccept(values, listType);
    onClose();
  };
  return (
    <Dialog
      title={t("graphPatterns.paste.title", { name })}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t("graphPatterns.paste.cancel")}</Button>
          {read.wrong.length > 0 ? (
            <Button onClick={() => accept(read.values.filter((v) => !read.wrong.includes(v)))}>
              {t("graphPatterns.paste.withoutWrong", { count: read.wrong.length })}
            </Button>
          ) : null}
          {tooMany ? (
            <Button onClick={() => accept(read.values.slice(0, DEFAULT_MAX_VALUES))}>
              {t("graphPatterns.paste.first", { max: number(DEFAULT_MAX_VALUES) })}
            </Button>
          ) : null}
          <Button
            variant="primary"
            disabled={read.values.length === 0 || read.wrong.length > 0 || tooMany}
            onClick={() => accept(read.values)}
          >
            {t("graphPatterns.paste.accept")}
          </Button>
        </>
      }
    >
      <Form>
        <Field id={`${id}-values`} label={t("graphPatterns.paste.label")}>
          <Hint id={`${id}-hint`}>{t("graphPatterns.paste.hint")}</Hint>
          <Textarea
            mono
            className="pattern-paste__values"
            rows={8}
            value={text}
            aria-describedby={`${id}-hint ${id}-read`}
            onChange={(event) => setText(event.currentTarget.value)}
            data-autofocus
          />
        </Field>
        <Field label={t("graphPatterns.paste.type")} id={`${id}-type`}>
          <Select value={listType} onChange={(v) => setListType(v as ParameterType)}>
            {LIST_TYPES.map((value) => (
              <option key={value} value={value}>
                {t(TYPE_TEXT[value])}
              </option>
            ))}
          </Select>
        </Field>
        <div id={`${id}-read`} role="status" className="pattern-paste__read">
          {text.trim() === "" ? null : (
            <p>
              {t("graphPatterns.paste.read", {
                count: number(read.values.length),
                duplicates: number(read.duplicates),
                empty: number(read.empty),
              })}{" "}
              {t("graphPatterns.paste.separators")}
            </p>
          )}
          {read.wrong.length === 0 ? null : (
            <FieldError announce={false}>
              {t("graphPatterns.paste.wrong", {
                count: read.wrong.length,
                values: read.wrong
                  .slice(0, 5)
                  .map((v) => (language === "de" ? `„${v}“` : `“${v}”`))
                  .join(", "),
              })}
            </FieldError>
          )}
          {tooMany ? (
            <FieldError announce={false}>
              {t("graphPatterns.paste.tooMany", { max: number(DEFAULT_MAX_VALUES) })}
            </FieldError>
          ) : null}
        </div>
        <Hint>{t("graphPatterns.paste.never")}</Hint>
      </Form>
    </Dialog>
  );
}
