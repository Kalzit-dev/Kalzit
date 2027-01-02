import { type ReactNode, useState } from "react";
import { Avatar } from "../components/Avatar";
import { Button } from "../components/Button";
import { ComboboxList } from "../components/Combobox";
import { Composer } from "../components/Composer";
import { Field, Textarea } from "../components/Field";
import { MultiSelect } from "../components/MultiSelect";
import { useCombobox } from "../components/useCombobox";
import { Case, Group } from "./GalleryParts";
import { useGalleryText } from "./messages";
import "./kitGallery.css";

/*
 * Writing a message (board Ask091, K10 and K11): the field that grows and the composer in each of
 * its states. A group of its own, so the pictures of the other groups stay as they are.
 */

const none = () => undefined;

/** A composer that keeps what is typed. */
function Writing({
  label,
  start,
  controls,
  note,
  busy = false,
  reason,
  footer = false,
  compact = false,
}: {
  label: string;
  start: string;
  controls?: ReactNode;
  note?: string;
  busy?: boolean;
  reason?: string;
  footer?: boolean;
  compact?: boolean;
}) {
  const g = useGalleryText();
  const [value, setValue] = useState(start);
  return (
    <div className="kit-gallery__fill">
      <Composer
        label={label}
        placeholder={g("kitGallery.askYourData")}
        value={value}
        onChange={setValue}
        onSubmit={none}
        lead={compact ? <Avatar name="Maren Holt" person="maren" size="large" /> : undefined}
        compact={compact}
        controls={controls}
        note={note}
        busy={busy}
        onStop={none}
        submitLabel={g("kitGallery.sendQuestion")}
        stopLabel={g("kitGallery.stopAnswer")}
        submitShortcut="ask.send"
        stopShortcut="ask.stop"
        submitDetail={g("kitGallery.newLine")}
        disabledReason={reason}
        footerStart={footer ? g("kitGallery.readsOnly") : undefined}
        footerEnd={footer ? g("kitGallery.localModel") : undefined}
      />
    </div>
  );
}

/** A list that completes what is typed, open as after "@". */
function Completing() {
  const g = useGalleryText();
  const [value, setValue] = useState("@m");
  const people = ["Maren Holt", "Milan Novak"].map((name) => ({ key: name, name }));
  const combobox = useCombobox({
    groups: [{ key: "people", options: people }],
    search: value,
    start: "Maren Holt",
    onChoose: ({ name }) => setValue(`@${name} `),
  });
  return (
    <div className="kit-gallery__fill">
      <Composer
        label={g("kitGallery.composerCompletes")}
        value={value}
        onChange={setValue}
        onSubmit={none}
        submitLabel={g("kitGallery.sendQuestion")}
        stopLabel={g("kitGallery.stopAnswer")}
        suggestions={{
          combobox,
          activeId: combobox.active === undefined ? undefined : combobox.optionId(combobox.active),
          title: g("kitGallery.peopleToMention"),
          status: undefined,
          children: (
            <ComboboxList
              combobox={combobox}
              label={g("kitGallery.peopleToMention")}
              renderOption={({ name }) => name}
            />
          ),
        }}
      />
    </div>
  );
}

export function Writings() {
  const g = useGalleryText();
  const question = g("kitGallery.whichRackIsWarmest");
  const long = Array.from({ length: 12 }, (_, line) => `${line + 1}. ${question}`).join("\n");
  const [sources, setSources] = useState<string[]>(["site"]);
  const controls = (
    <Button variant="ghost" size="small" icon="link">
      {g("kitGallery.context")}
    </Button>
  );
  return (
    <Group id="kit-composer" title={g("kitGallery.writing")}>
      <Case name="Textarea, autoGrow: one line, several, at most four">
        <div className="kit-gallery__fill">
          <Field label={g("kitGallery.oneLine")}>
            <Textarea autoGrow defaultValue={question} />
          </Field>
          <Field label={g("kitGallery.severalLines")}>
            <Textarea autoGrow defaultValue={`${question}\n${question}\n${question}`} />
          </Field>
          <Field label={g("kitGallery.scrolls")}>
            <Textarea autoGrow maxRows={4} defaultValue={long} />
          </Field>
        </div>
      </Case>
      <Case name="Composer: empty, with a footer">
        <Writing label={g("kitGallery.composerEmpty")} start="" controls={controls} footer />
      </Case>
      <Case name="Composer: text, with a choice of sources">
        <Writing
          label={g("kitGallery.composerText")}
          start={question}
          controls={
            <>
              {controls}
              <MultiSelect
                appearance="inline"
                label={g("kitGallery.composerSources")}
                value={sources}
                onChange={setSources}
                options={[
                  { value: "site", label: g("kitGallery.composerSource") },
                  { value: "shop", label: g("kitGallery.composerOtherSource") },
                ]}
              />
            </>
          }
          footer
        />
      </Case>
      <Case name="Composer: more lines than it grows to">
        <Writing label={g("kitGallery.composerLong")} start={long} controls={controls} />
      </Case>
      <Case name="Composer: running">
        <Writing label={g("kitGallery.composerRunning")} start="" controls={controls} busy />
      </Case>
      <Case name="Composer: with a note">
        <Writing
          label={g("kitGallery.composerNote")}
          start={question}
          controls={controls}
          note={g("kitGallery.requestsLeft")}
        />
      </Case>
      <Case name="Composer: completing a name">
        <Completing />
      </Case>
      <Case name="Composer: one line until it is used, with who writes">
        <Writing label={g("kitGallery.composerCompact")} start="" controls={controls} compact />
      </Case>
      <Case name="Composer: blocked with a reason">
        <Writing
          label={g("kitGallery.composerBlocked")}
          start={question}
          controls={controls}
          reason={g("kitGallery.requestsUsedUp")}
        />
      </Case>
    </Group>
  );
}
