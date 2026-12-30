import { useId, useState } from "react";
import { TabPanel, Tabs } from "../../../../ui/src/components/Tabs";
import { TABS_TEXT } from "./Tabs.spec";
import type { ExampleProps } from "./types";

type Key = "settings" | "queries" | "rules" | "access" | "history";
const KEYS: readonly Key[] = ["settings", "queries", "rules", "access", "history"];
const COUNTS: Partial<Record<Key, number>> = { queries: 12, rules: 3 };

/** The page Tabs: the views of a data source, the chosen one's panel below. At 360 they
 * do not fit in one line, so the select takes their place. */
export default function TabsExample({ locale, values }: ExampleProps) {
  const text = TABS_TEXT[locale];
  const idBase = useId();
  const [tab, setTab] = useState<Key>("settings");
  const tabs = KEYS.map((key, index) => ({
    key,
    label: text.tabs[index],
    count: values.count === "on" ? COUNTS[key] : undefined,
  }));
  return (
    <div>
      <Tabs
        label={text.label}
        idBase={idBase}
        tabs={tabs}
        value={tab}
        onChange={setTab}
        size={values.size === "small" ? "small" : "medium"}
      />
      <TabPanel idBase={idBase} value={tab}>
        <p>{text.panels[KEYS.indexOf(tab)]}</p>
      </TabPanel>
    </div>
  );
}
