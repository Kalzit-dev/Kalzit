import type { KeyboardEvent } from "react";
import { Avatar } from "../../components/Avatar";
import { PictureTile } from "../../components/ChoiceCard";
import { RadioGroup } from "../../components/Radio";
import { useI18n } from "../../i18n/i18n";
import { isComposingKey } from "../../lib/ime";
import "../ownPicture.css";

// Most are under the inline limit and part of this chunk; the rest are files of the server itself.
const FILES = import.meta.glob<string>("./*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});

/** Minerals first, then animals; the ids are the files' names. */
const PICTURES = [
  ["calcite", "people.picture.builtIn.calcite"],
  ["amethyst", "people.picture.builtIn.amethyst"],
  ["emerald", "people.picture.builtIn.emerald"],
  ["ruby", "people.picture.builtIn.ruby"],
  ["fluorite", "people.picture.builtIn.fluorite"],
  ["pyrite", "people.picture.builtIn.pyrite"],
  ["tourmaline", "people.picture.builtIn.tourmaline"],
  ["agate", "people.picture.builtIn.agate"],
  ["fox", "people.picture.builtIn.fox"],
  ["owl", "people.picture.builtIn.owl"],
  ["cat", "people.picture.builtIn.cat"],
  ["bear", "people.picture.builtIn.bear"],
  ["rabbit", "people.picture.builtIn.rabbit"],
  ["panda", "people.picture.builtIn.panda"],
  ["penguin", "people.picture.builtIn.penguin"],
  ["wolf", "people.picture.builtIn.wolf"],
] as const;

const STEPS: Record<string, 1 | -1> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export interface BuiltInPicturesProps {
  /** The one that is the stored picture, where this visit knows it; null otherwise. */
  value: string | null;
  /** Nothing can be stored now: no upload is left. */
  disabled: boolean;
  onPick: (id: string, url: string) => void;
}

/** "Or pick one of ours": Kalzit's own pictures, one of which a click stores at once. */
export function BuiltInPictures({ value, disabled, onPick }: BuiltInPicturesProps) {
  const { t } = useI18n();
  const url = (id: string) => FILES[`./${id}.svg`] ?? "";

  // Every choice is stored and counts as an upload, so the arrow keys only move the focus here;
  // Space (the browser's own) or Enter chooses.
  function onKeys(event: KeyboardEvent<HTMLDivElement>) {
    const radio = event.target;
    if (!(radio instanceof HTMLInputElement) || isComposingKey(event)) {
      return;
    }
    const step = STEPS[event.key];
    if (step !== undefined) {
      event.preventDefault();
      const all = [...event.currentTarget.querySelectorAll<HTMLInputElement>("input:enabled")];
      all[(all.indexOf(radio) + step + all.length) % all.length]?.focus();
    } else if (event.key === "Enter") {
      event.preventDefault();
      radio.click();
    }
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only hears the keys of the radios in it
    <div className="built-in-pictures" onKeyDown={onKeys}>
      <RadioGroup
        label={t("people.picture.builtIn.title")}
        hint={t("people.picture.builtIn.keys")}
        columns={8}
        value={value}
        onChange={(id) => onPick(id, url(id))}
      >
        {PICTURES.map(([id, name]) => (
          <PictureTile
            key={id}
            layout="small"
            value={id}
            label={t(name)}
            disabled={disabled}
            picture={
              <span className="built-in-pictures__face">
                <Avatar name={t(name)} size="choice" src={url(id)} />
              </span>
            }
          />
        ))}
      </RadioGroup>
    </div>
  );
}
