import { useState } from "react";
import { Input } from "../../../../ui/src/components/Field";
import {
  SettingCard,
  SettingRow,
  type SettingState,
} from "../../../../ui/src/components/SettingRow";
import { Switch } from "../../../../ui/src/components/Switch";
import { SETTING_TEXT } from "./SettingRow.spec";
import type { ExampleProps } from "./types";

const STATES: Readonly<Record<string, SettingState>> = {
  changed: { kind: "changed", defaultText: "30", onReset: () => undefined },
  inherited: { kind: "inherited", value: "30" },
  limited: { kind: "limited", max: "90" },
  saving: { kind: "saving" },
  overridden: { kind: "overridden", source: "KALZIT_SETTING_SHARING_MAX_EXPIRY_DAYS" },
};

/** The page SettingRow: two settings that apply at once, the second with what applies to it. */
export default function SettingRowExample({ locale, values }: ExampleProps) {
  const text = SETTING_TEXT[locale];
  const [on, setOn] = useState(true);
  const state = values.state ?? "default";
  const wrong = state === "error";
  return (
    <SettingCard title={text.title} lead={text.lead}>
      <SettingRow label={text.links} help={text.linksHelp}>
        <Switch checked={on} onChange={() => setOn(!on)} />
      </SettingRow>
      <SettingRow
        label={text.days}
        width="number"
        state={STATES[state] ?? null}
        error={wrong ? text.error : undefined}
        announceError={false}
      >
        <Input
          key={state}
          inputMode="numeric"
          defaultValue={wrong ? "999" : "60"}
          disabled={state === "overridden"}
        />
      </SettingRow>
    </SettingCard>
  );
}
