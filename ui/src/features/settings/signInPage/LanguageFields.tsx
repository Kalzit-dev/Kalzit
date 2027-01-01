import { useState } from "react";
import { Field, FieldGroup, Input, Textarea } from "../../../components/Field";
import { LANGUAGES, type Language, useI18n } from "../../../i18n/i18n";
import type { Texts } from "./api";
import { otherLanguage } from "./texts";
import "./signInPage.css";

/**
 * A text with one field per language. An empty one says which text visitors see in its place:
 * the server's default language first, then the other.
 */
export function LanguageFields({
  label,
  value,
  onChange,
  onLeave,
  max,
  rows = 1,
  disabled = false,
  error,
}: {
  label: string;
  value: Texts;
  onChange: (value: Texts) => void;
  /** One of the fields was left: the moment to save where a text applies at once. */
  onLeave?: (() => void) | undefined;
  max: number;
  /** 1 for a single line. */
  rows?: number;
  disabled?: boolean;
  error?: string | undefined;
}) {
  const { t } = useI18n();
  const hint = (language: Language) =>
    value[language].trim() === "" && value[otherLanguage(language)].trim() !== ""
      ? t(`signInPage.fallback.${otherLanguage(language)}`)
      : undefined;
  return (
    <FieldGroup label={<span className="visually-hidden">{label}</span>} error={error}>
      <div className="signin-page__languages">
        {LANGUAGES.map((language) => {
          const props = {
            value: value[language],
            maxLength: max,
            disabled,
            lang: language,
            onBlur: onLeave,
          };
          const set = (text: string) => onChange({ ...value, [language]: text });
          return (
            <Field key={language} label={t(`language.${language}`)} hint={hint(language)}>
              {rows === 1 ? (
                <Input {...props} onChange={(event) => set(event.currentTarget.value)} />
              ) : (
                <Textarea
                  {...props}
                  rows={rows}
                  onChange={(event) => set(event.currentTarget.value)}
                />
              )}
            </Field>
          );
        })}
      </div>
    </FieldGroup>
  );
}

/** The same, saved when a field is left; what was typed stays while the server says no. */
export function SavedLanguageFields({
  stored,
  onSave,
  ...rest
}: {
  stored: Texts;
  onSave: (value: Texts) => void;
} & Omit<Parameters<typeof LanguageFields>[0], "value" | "onChange" | "onLeave">) {
  const [value, setValue] = useState(stored);
  // What is stored now shows in a field, unless something else was typed there meanwhile.
  const [seen, setSeen] = useState(stored);
  if (seen.de !== stored.de || seen.en !== stored.en) {
    setSeen(stored);
    setValue({
      de: value.de === seen.de ? stored.de : value.de,
      en: value.en === seen.en ? stored.en : value.en,
    });
  }
  return (
    <LanguageFields
      {...rest}
      value={value}
      onChange={setValue}
      onLeave={() => {
        if (value.de !== stored.de || value.en !== stored.en) {
          onSave(value);
        }
      }}
    />
  );
}
