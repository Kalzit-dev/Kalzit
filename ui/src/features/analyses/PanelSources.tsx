import { useState } from "react";
import { Button } from "../../components/Button";
import { ChoiceCard } from "../../components/ChoiceCard";
import { Radio, RadioGroup } from "../../components/Radio";
import { useI18n } from "../../i18n/i18n";
import type { PanelModel } from "../dashboards/model";
import { visualizationName } from "./visualization";
import "./analyses.css";

/** How a new panel begins: its own query, a saved analysis, or a copy of another panel. */
export type PanelStart = "new" | "analysis" | "panel";

const STARTS: readonly PanelStart[] = ["new", "analysis", "panel"];

const LABELS = {
  new: ["analyses.start.new", "analyses.start.newHint"],
  analysis: ["analyses.start.analysis", "analyses.start.analysisHint"],
  panel: ["analyses.start.panel", "analyses.start.panelHint"],
} as const;

export function PanelStartChoice({
  value,
  onChange,
  withPanels,
}: {
  value: PanelStart;
  onChange: (start: PanelStart) => void;
  /** Whether the dashboard has other panels to copy. */
  withPanels: boolean;
}) {
  const { t } = useI18n();
  return (
    <>
      <RadioGroup
        label={t("analyses.start.label")}
        hideLabel
        columns={3}
        className="panel-start"
        value={value}
        onChange={onChange}
      >
        {STARTS.filter((start) => start !== "panel" || withPanels).map((start) => (
          <ChoiceCard
            compact
            key={start}
            value={start}
            label={t(LABELS[start][0])}
            description={t(LABELS[start][1])}
          />
        ))}
      </RadioGroup>
      {/* What the chosen card does, for who has no pointer to rest on it; read out at the card. */}
      <p className="panel-start__hint" aria-hidden="true">
        {t(LABELS[value][1])}
      </p>
    </>
  );
}

/** "From another panel": one of the dashboard's panels, copied with its queries and look. */
export function PanelCopyPicker({
  panels,
  onApply,
}: {
  panels: readonly PanelModel[];
  onApply: (panel: PanelModel) => void;
}) {
  const { t } = useI18n();
  const [chosen, setChosen] = useState<string | undefined>(panels[0]?.id);
  const panel = panels.find((p) => p.id === chosen);
  return (
    <section className="panel-copy" aria-label={t("analyses.start.panel")}>
      <RadioGroup
        label={t("analyses.start.panelPick")}
        hideLabel
        value={chosen ?? null}
        onChange={setChosen}
      >
        {panels.map((p) => (
          <Radio
            key={p.id}
            value={p.id}
            label={p.title === "" ? t("dashboards.panel.untitled") : p.title}
            detail={visualizationName(t, p.type)}
          />
        ))}
      </RadioGroup>
      <div className="analysis-picker__foot">
        <span className="analysis-row__detail">{t("analyses.start.panelCopyHint")}</span>
        <Button
          variant="primary"
          disabled={panel === undefined}
          onClick={() => panel !== undefined && onApply(panel)}
        >
          {t("analyses.start.panelApply")}
        </Button>
      </div>
    </section>
  );
}
